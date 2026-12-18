/**
 * MediaToolJobQueue · 媒体工具后台任务队列（串行执行 + 进度事件 + 取消）
 *
 * - 同一时刻只跑一个媒体任务，避免多个 FFmpeg / Sharp 批处理同时抢 CPU/IO；
 * - 其余任务排队（可跨工具页签持续运行），通过 emit 回调把快照推给渲染层；
 * - 取消：排队中立即标记 cancelled；运行中触发 AbortSignal，由执行器停止 FFmpeg 并清理半成品；
 * - 完成/取消/失败的任务快照保留一段时间，供渲染层重新挂载后通过 list() 恢复进度与结果。
 */
import { randomUUID } from 'node:crypto'
import type {
  MediaJobHandle,
  MediaJobProgress,
  MediaToolBatchResult,
  MediaToolRequest
} from '@shared/mediaTools'
import type { MediaToolBatchContext } from './MediaToolBatchRunner'

export interface MediaToolJobQueueDeps {
  execute: (request: MediaToolRequest, ctx: MediaToolBatchContext) => Promise<MediaToolBatchResult>
  emit: (progress: MediaJobProgress) => void
  now?: () => number
  createId?: () => string
  /** 已完成任务保留时长（毫秒），默认 30 分钟 */
  retentionMs?: number
  /** 任务快照上限（优先清理最早完成的），默认 30 */
  maxJobs?: number
  formatError?: (error: unknown) => string
}

interface InternalJob {
  request: MediaToolRequest
  snapshot: MediaJobProgress
  controller: AbortController | null
}

function cloneRequest(request: MediaToolRequest): MediaToolRequest {
  return {
    ...request,
    ids: [...request.ids],
    ...('options' in request && request.options ? { options: { ...request.options } } : {})
  } as MediaToolRequest
}

function cloneSnapshot(snapshot: MediaJobProgress): MediaJobProgress {
  const base: MediaJobProgress = { ...snapshot, request: cloneRequest(snapshot.request) }
  if (!snapshot.result) return base
  return {
    ...base,
    result: {
      ...snapshot.result,
      processed: snapshot.result.processed.map((item) => ({ ...item })),
      failed: snapshot.result.failed.map((item) => ({ ...item }))
    }
  }
}

function isTerminal(state: MediaJobProgress['state']): boolean {
  return state === 'done' || state === 'cancelled' || state === 'failed'
}

export class MediaToolJobQueue {
  private readonly jobs = new Map<string, InternalJob>()
  private readonly queue: string[] = []
  private runningId: string | null = null
  private readonly now: () => number
  private readonly createId: () => string
  private readonly retentionMs: number
  private readonly maxJobs: number
  private readonly formatError: (error: unknown) => string

  constructor(private readonly deps: MediaToolJobQueueDeps) {
    this.now = deps.now ?? ((): number => Date.now())
    this.createId = deps.createId ?? ((): string => randomUUID())
    this.retentionMs = deps.retentionMs ?? 30 * 60_000
    this.maxJobs = deps.maxJobs ?? 30
    this.formatError =
      deps.formatError ??
      ((error: unknown): string =>
        error instanceof Error ? error.message : String(error ?? '媒体任务执行失败'))
  }

  start(request: MediaToolRequest): MediaJobHandle {
    this.prune()
    const jobId = this.createId()
    const total = new Set(request.ids).size
    const snapshot: MediaJobProgress = {
      jobId,
      tool: request.tool,
      request: cloneRequest(request),
      state: 'queued',
      total,
      completed: 0,
      processed: 0,
      failed: 0,
      skipped: 0,
      createdAt: this.now()
    }
    this.jobs.set(jobId, { request: cloneRequest(request), snapshot, controller: null })
    this.queue.push(jobId)
    this.emit(jobId)
    queueMicrotask(() => this.pump())
    return { jobId, total }
  }

  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId)
    if (!job) return false
    if (job.snapshot.state === 'queued') {
      const idx = this.queue.indexOf(jobId)
      if (idx >= 0) this.queue.splice(idx, 1)
      job.snapshot = {
        ...job.snapshot,
        state: 'cancelled',
        cancelling: false,
        finishedAt: this.now(),
        result: { ok: false, processed: [], failed: [], skipped: 0, cancelled: true }
      }
      this.emit(jobId)
      return true
    }
    if (job.snapshot.state === 'running') {
      if (job.snapshot.cancelling) return true
      job.snapshot = { ...job.snapshot, cancelling: true }
      this.emit(jobId)
      job.controller?.abort()
      return true
    }
    return false
  }

  list(): MediaJobProgress[] {
    this.prune()
    return [...this.jobs.values()]
      .map((job) => cloneSnapshot(job.snapshot))
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  get(jobId: string): MediaJobProgress | null {
    const job = this.jobs.get(jobId)
    return job ? cloneSnapshot(job.snapshot) : null
  }

  private emit(jobId: string): void {
    const job = this.jobs.get(jobId)
    if (!job) return
    this.deps.emit(cloneSnapshot(job.snapshot))
  }

  private pump(): void {
    if (this.runningId) return
    while (this.queue.length > 0) {
      const jobId = this.queue.shift()
      if (!jobId) return
      const job = this.jobs.get(jobId)
      if (!job || job.snapshot.state !== 'queued') continue
      const controller = new AbortController()
      job.controller = controller
      this.runningId = jobId
      job.snapshot = { ...job.snapshot, state: 'running', startedAt: this.now() }
      this.emit(jobId)
      void this.runJob(job, controller)
      return
    }
  }

  private async runJob(job: InternalJob, controller: AbortController): Promise<void> {
    const jobId = job.snapshot.jobId
    try {
      const result = await this.deps.execute(job.request, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (job.snapshot.state !== 'running') return
          job.snapshot = {
            ...job.snapshot,
            completed: progress.completed,
            processed: progress.processed,
            failed: progress.failed,
            skipped: progress.skipped,
            currentFile: progress.currentFile
          }
          this.emit(jobId)
        }
      })
      const cancelled = controller.signal.aborted || result.cancelled === true
      const finalResult: MediaToolBatchResult = cancelled
        ? { ...result, ok: false, cancelled: true }
        : result
      job.snapshot = {
        ...job.snapshot,
        state: cancelled ? 'cancelled' : 'done',
        cancelling: false,
        completed: finalResult.processed.length + finalResult.failed.length + finalResult.skipped,
        processed: finalResult.processed.length,
        failed: finalResult.failed.length,
        skipped: finalResult.skipped,
        currentFile: undefined,
        result: finalResult,
        finishedAt: this.now()
      }
    } catch (error) {
      const cancelled = controller.signal.aborted
      const baseResult: MediaToolBatchResult = {
        ok: false,
        processed: [],
        failed: [],
        skipped: 0
      }
      job.snapshot = {
        ...job.snapshot,
        state: cancelled ? 'cancelled' : 'failed',
        cancelling: false,
        currentFile: undefined,
        error: cancelled ? undefined : this.formatError(error),
        result: cancelled ? { ...baseResult, cancelled: true } : undefined,
        finishedAt: this.now()
      }
    } finally {
      job.controller = null
      this.runningId = null
      this.emit(jobId)
      this.pump()
    }
  }

  private prune(): void {
    const now = this.now()
    for (const [id, job] of this.jobs) {
      if (
        isTerminal(job.snapshot.state) &&
        job.snapshot.finishedAt !== undefined &&
        now - job.snapshot.finishedAt > this.retentionMs
      ) {
        this.jobs.delete(id)
      }
    }
    if (this.jobs.size <= this.maxJobs) return
    const removable = [...this.jobs.entries()]
      .filter(([, job]) => isTerminal(job.snapshot.state))
      .sort((a, b) => (a[1].snapshot.createdAt ?? 0) - (b[1].snapshot.createdAt ?? 0))
    while (this.jobs.size > this.maxJobs && removable.length > 0) {
      const oldest = removable.shift()
      if (oldest) this.jobs.delete(oldest[0])
    }
  }
}
