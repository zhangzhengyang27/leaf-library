/**
 * Frond · 本地文件索引（主进程客户端）
 *
 * 索引扫描与 SQLite FTS5 全部在 file-index-worker utilityProcess 中运行，主进程只负责 RPC 代理；
 * worker 崩溃时按指数退避重启（最多 5 次），超限进入降级态（status 返回空索引、search 返回空数组）。
 * 对外 IPC 语义保持不变：status / indexRoots / search / hasPath / clear。
 */
import { join } from 'path'
import { app, utilityProcess } from 'electron'
import type { FileIndexHit, FileIndexStatus } from '../../../shared/frond/wire/workspace'
import { isFileIndexResponse, makeRequest, type FileIndexRequestType } from '../fileIndex/protocol'

export interface WorkerLike {
  postMessage(message: unknown): void
  on(event: 'message', listener: (message: unknown) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  kill(): void
  readonly stdout?: NodeJS.ReadableStream | null
  readonly stderr?: NodeJS.ReadableStream | null
}

type SpawnFn = () => WorkerLike

const MAX_RESTARTS = 5
const BASE_BACKOFF_MS = 1000
export const RPC_TIMEOUT_MS = 10_000
/** 全量扫描可能到分钟级，专用长超时防假失败；worker 真崩溃走 exit 立即 reject */
export const INDEX_RPC_TIMEOUT_MS = 10 * 60_000

const EMPTY_STATUS: FileIndexStatus = {
  roots: [],
  indexedCount: 0,
  updatedAt: 0,
  indexing: false
}

function workerEntryPath(): string {
  const base = join(__dirname, 'file-index-worker.js')
  if (!app.isPackaged) return base
  return base.replace('app.asar', 'app.asar.unpacked')
}

function defaultSpawn(): WorkerLike {
  const child = utilityProcess.fork(workerEntryPath(), [app.getPath('userData')], {
    serviceName: 'leaf-file-index-worker',
    stdio: 'pipe'
  })
  return child as unknown as WorkerLike
}

interface PendingEntry {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class FileIndexService {
  private worker: WorkerLike | null = null
  private pending = new Map<number, PendingEntry>()
  private seq = 0
  private restarts = 0
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private degraded = false

  constructor(private readonly spawnFn: SpawnFn = defaultSpawn) {}

  private ensureWorker(): void {
    if (this.worker || this.restartTimer) return
    if (this.degraded) {
      // 允许后续请求重新拉起，恢复文件搜索
      this.degraded = false
      this.restarts = 0
    }
    this.spawnWorker()
  }

  private spawnWorker(): void {
    let worker: WorkerLike
    try {
      worker = this.spawnFn()
    } catch (error) {
      console.error('[FileIndex] 索引进程启动失败:', (error as Error).message)
      this.onWorkerExit()
      return
    }
    worker.on('message', (message: unknown) => {
      if (!isFileIndexResponse(message)) return
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.ok) entry.resolve(message.result)
      else entry.reject(new Error(message.error ?? 'file-index worker error'))
    })
    worker.on('exit', (code: number) => {
      console.error('[FileIndex] 索引进程退出 code=' + code)
      if (this.worker === worker) this.worker = null
      this.onWorkerExit()
    })
    worker.stderr?.on?.('data', (chunk: Buffer) =>
      console.error('[file-index-worker]', String(chunk).trim())
    )
    worker.stdout?.on?.('data', (chunk: Buffer) =>
      console.log('[file-index-worker]', String(chunk).trim())
    )
    this.worker = worker
  }

  private onWorkerExit(): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new Error('file-index worker exited'))
    }
    this.pending.clear()
    if (this.restarts >= MAX_RESTARTS) {
      this.degraded = true
      console.error('[FileIndex] 索引进程反复退出，已降级为空索引')
      return
    }
    const delay = BASE_BACKOFF_MS * 2 ** this.restarts
    this.restarts += 1
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      if (!this.degraded) this.spawnWorker()
    }, delay)
  }

  private rpc<T>(
    type: FileIndexRequestType,
    payload?: unknown,
    timeoutMs = RPC_TIMEOUT_MS
  ): Promise<T> {
    this.ensureWorker()
    const worker = this.worker
    if (!worker) return Promise.reject(new Error('file-index worker unavailable'))
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`file-index rpc ${type} timeout`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })
      try {
        worker.postMessage(makeRequest(id, type, payload))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  async status(): Promise<FileIndexStatus> {
    try {
      return await this.rpc<FileIndexStatus>('status')
    } catch (error) {
      console.error('[FileIndex] status 失败:', (error as Error).message)
      return { ...EMPTY_STATUS }
    }
  }

  async indexRoots(roots: string[]): Promise<FileIndexStatus> {
    return this.rpc<FileIndexStatus>('indexRoots', roots, INDEX_RPC_TIMEOUT_MS)
  }

  async search(query: string, limit = 20): Promise<FileIndexHit[]> {
    try {
      return await this.rpc<FileIndexHit[]>('search', { query, limit })
    } catch (error) {
      console.error('[FileIndex] search 失败:', (error as Error).message)
      return []
    }
  }

  async hasPath(target: string): Promise<boolean> {
    try {
      return await this.rpc<boolean>('hasPath', target)
    } catch {
      return false
    }
  }

  async clear(): Promise<FileIndexStatus> {
    try {
      return await this.rpc<FileIndexStatus>('clear')
    } catch {
      return { ...EMPTY_STATUS }
    }
  }

  dispose(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new Error('file-index worker disposed'))
    }
    this.pending.clear()
    this.worker?.kill()
    this.worker = null
  }
}

export const fileIndexService = new FileIndexService()
