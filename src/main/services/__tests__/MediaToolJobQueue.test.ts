// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { MediaJobProgress, MediaToolBatchResult, MediaToolRequest } from '@shared/mediaTools'
import { MediaToolJobQueue } from '../MediaToolJobQueue'
import type { MediaToolBatchContext } from '../MediaToolBatchRunner'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return Promise.resolve()
    .then(() => undefined)
    .then(() => undefined)
    .then(() => undefined)
}

function okResult(name = 'out.png'): MediaToolBatchResult {
  return {
    ok: true,
    processed: [
      {
        sourceId: 'src',
        fileName: 'in.png',
        outputId: 'out-id',
        outputName: name,
        outputPath: `/tmp/${name}`,
        beforeBytes: 100,
        afterBytes: 50
      }
    ],
    failed: [],
    skipped: 0
  }
}

function privacyRequest(id = 'a'): MediaToolRequest {
  return { tool: 'privacy-clean', ids: [id] }
}

describe('MediaToolJobQueue', () => {
  it('串行执行、逐条转发进度并保留终态快照', async () => {
    const calls: Array<{
      request: MediaToolRequest
      ctx: MediaToolBatchContext
      d: Deferred<MediaToolBatchResult>
    }> = []
    const events: MediaJobProgress[] = []
    let seq = 0
    let clock = 1000
    const queue = new MediaToolJobQueue({
      execute: (request, ctx) => {
        const d = deferred<MediaToolBatchResult>()
        calls.push({ request, ctx, d })
        return d.promise
      },
      emit: (progress) => events.push(progress),
      createId: () => `job-${++seq}`,
      now: () => ++clock
    })

    const first = queue.start(privacyRequest('a'))
    const second = queue.start({
      tool: 'video-compress',
      ids: ['b', 'b'],
      options: { codec: 'h264', crf: 23 }
    })
    expect(first.total).toBe(1)
    expect(second.total).toBe(1) // 去重后的素材数
    expect(queue.list().map((job) => job.state)).toEqual(['queued', 'queued'])
    expect(events[0]).toMatchObject({ jobId: 'job-1', state: 'queued', total: 1 })

    await flush()
    expect(calls).toHaveLength(1)
    expect(queue.get('job-1')?.state).toBe('running')
    expect(queue.get('job-2')?.state).toBe('queued')

    calls[0].ctx.onProgress?.({
      processed: 0,
      failed: 0,
      skipped: 0,
      completed: 0,
      currentFile: 'a.jpg'
    })
    expect(queue.get('job-1')).toMatchObject({
      currentFile: 'a.jpg',
      completed: 0,
      state: 'running'
    })

    calls[0].d.resolve(okResult('first.webp'))
    await flush()
    expect(queue.get('job-1')).toMatchObject({ state: 'done', processed: 1, completed: 1 })
    expect(queue.get('job-1')?.result?.processed[0].outputName).toBe('first.webp')
    expect(queue.get('job-2')?.state).toBe('running')
    expect(calls).toHaveLength(2)

    calls[1].d.resolve(okResult('second.mp4'))
    await flush()
    expect(queue.get('job-2')?.state).toBe('done')
    expect(queue.list().map((job) => job.jobId)).toEqual(['job-1', 'job-2'])
  })

  it('取消排队中的任务：立即标记 cancelled 且不会被执行', async () => {
    const calls: Array<{ d: Deferred<MediaToolBatchResult> }> = []
    let seq = 0
    const queue = new MediaToolJobQueue({
      execute: () => {
        const d = deferred<MediaToolBatchResult>()
        calls.push({ d })
        return d.promise
      },
      emit: () => undefined,
      createId: () => `job-${++seq}`
    })

    queue.start(privacyRequest('a'))
    queue.start(privacyRequest('b'))
    await flush()
    expect(calls).toHaveLength(1)

    expect(queue.cancel('job-2')).toBe(true)
    expect(queue.get('job-2')).toMatchObject({
      state: 'cancelled',
      result: { ok: false, processed: [], failed: [], skipped: 0, cancelled: true }
    })
    // 终态任务再次取消返回 false
    expect(queue.cancel('job-2')).toBe(false)

    calls[0].d.resolve(okResult())
    await flush()
    expect(calls).toHaveLength(1)
    expect(queue.get('job-1')?.state).toBe('done')
  })

  it('取消运行中的任务：标记 cancelling、触发 AbortSignal，并继续执行后续排队任务', async () => {
    const calls: Array<{ ctx: MediaToolBatchContext; d: Deferred<MediaToolBatchResult> }> = []
    const events: MediaJobProgress[] = []
    let seq = 0
    const queue = new MediaToolJobQueue({
      execute: (_request, ctx) => {
        const d = deferred<MediaToolBatchResult>()
        calls.push({ ctx, d })
        return d.promise
      },
      emit: (progress) => events.push(progress),
      createId: () => `job-${++seq}`
    })

    queue.start(privacyRequest('a'))
    queue.start(privacyRequest('b'))
    await flush()

    expect(queue.cancel('job-1')).toBe(true)
    expect(queue.get('job-1')).toMatchObject({ state: 'running', cancelling: true })
    expect(calls[0].ctx.signal?.aborted).toBe(true)
    expect(events.some((e) => e.jobId === 'job-1' && e.cancelling === true)).toBe(true)

    // 执行器响应中止并抛错
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    calls[0].d.reject(abortError)
    await flush()
    expect(queue.get('job-1')).toMatchObject({
      state: 'cancelled',
      cancelling: false,
      processed: 0
    })
    expect(queue.get('job-1')?.result?.cancelled).toBe(true)
    expect(queue.get('job-1')?.error).toBeUndefined()
    // 下一个排队任务自动开始
    expect(calls).toHaveLength(2)
    expect(queue.get('job-2')?.state).toBe('running')

    calls[1].d.resolve(okResult())
    await flush()
    expect(queue.get('job-2')?.state).toBe('done')
    // 运行中取消前旧进度回调即使晚到也不能覆盖终态
    calls[0].ctx.onProgress?.({ processed: 1, failed: 0, skipped: 0, completed: 1 })
    expect(queue.get('job-1')?.state).toBe('cancelled')
  })

  it('执行器抛错：标记 failed、脱敏错误信息并释放队列', async () => {
    let seq = 0
    const queue = new MediaToolJobQueue({
      execute: () => Promise.reject(new Error('raw /home/secret/file.mp4 failed')),
      emit: () => undefined,
      createId: () => `job-${++seq}`,
      formatError: () => '处理失败（已脱敏）'
    })
    queue.start(privacyRequest('a'))
    await flush()
    expect(queue.get('job-1')).toMatchObject({
      state: 'failed',
      error: '处理失败（已脱敏）',
      result: undefined
    })
    // 失败后不阻塞后续任务
    let calls = 0
    const queue2 = new MediaToolJobQueue({
      execute: () => {
        calls += 1
        return Promise.resolve(okResult())
      },
      emit: () => undefined
    })
    queue2.start(privacyRequest('x'))
    queue2.start(privacyRequest('y'))
    await flush()
    expect(calls).toBe(2)
  })
})
