import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: vi.fn(() => '/tmp/leaf-test-user-data') },
  utilityProcess: { fork: vi.fn() }
}))

import { FileIndexService, type WorkerLike } from '../../services/FileIndexService'

type Listener = (payload: unknown) => void

class FakeWorker implements WorkerLike {
  readonly stdout = null
  readonly stderr = null
  private listeners = new Map<string, Listener[]>()
  readonly kill = vi.fn()
  readonly postMessage = vi.fn((message: unknown) => {
    this.onPostMessage?.(message)
  })
  onPostMessage?: (message: unknown) => void

  on(event: 'message', listener: (message: unknown) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  on(
    event: 'message' | 'exit',
    listener: ((message: unknown) => void) | ((code: number) => void)
  ): unknown {
    const list = this.listeners.get(event) ?? []
    list.push(listener as Listener)
    this.listeners.set(event, list)
    return this
  }

  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload)
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('FileIndexService (worker RPC client)', () => {
  it('代理 status/indexRoots/search/clear/hasPath 并原样转发 RPC 结果', async () => {
    const worker = new FakeWorker()
    const spawn = vi.fn(() => worker)
    const svc = new FileIndexService(spawn)
    const status = { roots: ['/a'], indexedCount: 2, updatedAt: 9, indexing: false }
    worker.onPostMessage = (message) => {
      const req = message as { id: number; type: string; payload?: unknown }
      if (req.type === 'status') worker.emit('message', { id: req.id, ok: true, result: status })
      else if (req.type === 'indexRoots')
        worker.emit('message', {
          id: req.id,
          ok: true,
          result: { ...status, roots: req.payload }
        })
      else if (req.type === 'search')
        worker.emit('message', {
          id: req.id,
          ok: true,
          result: [
            { path: '/a/x.md', name: 'x.md', dir: '/a', ext: 'md', size: 0, mtimeMs: 0, score: 70 }
          ]
        })
      else if (req.type === 'hasPath')
        worker.emit('message', { id: req.id, ok: true, result: true })
      else if (req.type === 'clear')
        worker.emit('message', {
          id: req.id,
          ok: true,
          result: { roots: [], indexedCount: 0, updatedAt: 10, indexing: false }
        })
    }
    expect(await svc.status()).toEqual(status)
    expect(await svc.indexRoots(['/a', '/b'])).toMatchObject({ roots: ['/a', '/b'] })
    expect((await svc.search('x', 10))[0]?.name).toBe('x.md')
    expect(await svc.hasPath('/a/x.md')).toBe(true)
    expect((await svc.clear()).indexedCount).toBe(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(worker.postMessage).toHaveBeenCalledTimes(5)
    svc.dispose()
    expect(worker.kill).toHaveBeenCalledTimes(1)
  })

  it('RPC 失败时回退空结果，indexRoots 抛错；worker 退出触发退避重启', async () => {
    vi.useFakeTimers()
    const first = new FakeWorker()
    const second = new FakeWorker()
    const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
    const svc = new FileIndexService(spawn)

    const pending = svc.indexRoots(['/a'])
    const rejected = expect(pending).rejects.toThrow('file-index worker exited')
    first.emit('exit', 1)
    await rejected
    expect(spawn).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(spawn).toHaveBeenCalledTimes(2)

    second.onPostMessage = (message) => {
      const req = message as { id: number; type: string }
      if (req.type === 'search') second.emit('message', { id: req.id, ok: false, error: 'boom' })
      if (req.type === 'status')
        second.emit('message', {
          id: req.id,
          ok: true,
          result: { roots: [], indexedCount: 0, updatedAt: 0, indexing: false }
        })
    }
    expect(await svc.search('x')).toEqual([])
    expect(await svc.status()).toEqual({
      roots: [],
      indexedCount: 0,
      updatedAt: 0,
      indexing: false
    })
    svc.dispose()
    expect(second.kill).toHaveBeenCalledTimes(1)
  })
})
