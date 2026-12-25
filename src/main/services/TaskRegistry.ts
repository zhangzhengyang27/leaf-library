/**
 * G-08 · 统一任务注册表
 *
 * 导入/索引/备份/合并原来各有各的进度条。这里只做一件事：把「正在发生什么」
 * 收成同一份可轮询快照（进度、速度、剩余、暂停/取消、失败项），不接管各子系统
 * 的写入逻辑。同步任务在 finally 里 finish，异常走 fail，不会留下幽灵进度。
 */
export type TaskKind = 'import' | 'index' | 'backup' | 'merge' | 'export'
export type TaskStatus = 'running' | 'paused' | 'done' | 'failed' | 'cancelled'

export interface TaskSnapshot {
  id: string
  kind: TaskKind
  title: string
  status: TaskStatus
  current: number
  total: number
  detail: string
  startedAt: number
  updatedAt: number
  speedPerSec: number
  etaSec: number | null
  failedItems: string[]
  pausable: boolean
  cancellable: boolean
  error: string
}

export interface StartTaskInput {
  kind: TaskKind
  title: string
  total?: number
  pausable?: boolean
  cancellable?: boolean
}

interface TaskInternal extends TaskSnapshot {
  samples: Array<{ t: number; current: number }>
  pausedAt?: number
  cancelHandler?: () => void
  pauseHandler?: (paused: boolean) => void
}

const MAX_FAILED_ITEMS = 20
const MAX_SAMPLES = 8

export class TaskRegistry {
  private tasks = new Map<string, TaskInternal>()
  private seq = 0

  start(input: StartTaskInput): TaskSnapshot {
    const now = Date.now()
    const id = `task-${now.toString(36)}-${(++this.seq).toString(36)}`
    const task: TaskInternal = {
      id,
      kind: input.kind,
      title: input.title.slice(0, 200),
      status: 'running',
      current: 0,
      total: Math.max(0, input.total ?? 0),
      detail: '',
      startedAt: now,
      updatedAt: now,
      speedPerSec: 0,
      etaSec: null,
      failedItems: [],
      pausable: input.pausable === true,
      cancellable: input.cancellable !== false,
      error: '',
      samples: [{ t: now, current: 0 }]
    }
    this.tasks.set(id, task)
    return this.snapshot(task)
  }

  update(
    id: string,
    patch: {
      current?: number
      total?: number
      detail?: string
      failedItem?: string
    }
  ): void {
    const task = this.tasks.get(id)
    if (!task || task.status === 'done' || task.status === 'cancelled') return
    const now = Date.now()
    if (typeof patch.total === 'number') task.total = Math.max(0, patch.total)
    if (typeof patch.current === 'number') {
      task.current = Math.max(0, Math.min(patch.current, task.total || patch.current))
      const last = task.samples[task.samples.length - 1]
      if (task.status !== 'paused' && (!last || last.current !== task.current)) {
        task.samples.push({ t: now, current: task.current })
        if (task.samples.length > MAX_SAMPLES) task.samples.shift()
      }
    }
    if (typeof patch.detail === 'string') task.detail = patch.detail.slice(0, 200)
    if (patch.failedItem) {
      const item = patch.failedItem.slice(0, 300)
      if (!task.failedItems.includes(item)) {
        task.failedItems.push(item)
        if (task.failedItems.length > MAX_FAILED_ITEMS) task.failedItems.shift()
      }
    }
    task.updatedAt = now
    this.recomputeSpeed(task)
  }

  private recomputeSpeed(task: TaskInternal): void {
    const first = task.samples[0]
    const last = task.samples[task.samples.length - 1]
    if (!first || !last || last.t === first.t) {
      task.speedPerSec = 0
    } else {
      task.speedPerSec = Math.max(0, (last.current - first.current) / ((last.t - first.t) / 1000))
    }
    if (task.speedPerSec > 0 && task.total > task.current) {
      task.etaSec = Math.ceil((task.total - task.current) / task.speedPerSec)
    } else {
      task.etaSec = null
    }
  }

  finish(id: string): void {
    const task = this.tasks.get(id)
    if (!task) return
    // 终态不可被 finally 里的 finish 覆盖：失败/取消必须保留原始结果
    if (task.status === 'failed' || task.status === 'cancelled' || task.status === 'done') return
    task.status = 'done'
    task.pausedAt = undefined
    if (task.total > 0) task.current = task.total
    task.etaSec = 0
    task.updatedAt = Date.now()
  }

  fail(id: string, error: string): void {
    const task = this.tasks.get(id)
    if (!task) return
    task.status = 'failed'
    task.pausedAt = undefined
    task.error = error.slice(0, 500)
    task.updatedAt = Date.now()
  }

  cancel(id: string): boolean {
    const task = this.tasks.get(id)
    if (!task || !task.cancellable || (task.status !== 'running' && task.status !== 'paused')) {
      return false
    }
    task.cancelHandler?.()
    task.status = 'cancelled'
    task.pausedAt = undefined
    task.updatedAt = Date.now()
    return true
  }

  setPaused(id: string, paused: boolean): boolean {
    const task = this.tasks.get(id)
    if (!task || !task.pausable) return false
    if (task.status !== 'running' && task.status !== 'paused') return false
    if (paused === (task.status === 'paused')) return true
    task.pauseHandler?.(paused)
    if (paused) {
      task.pausedAt = Date.now()
      task.status = 'paused'
      task.etaSec = null
    } else {
      // 暂停时长不该算进速度/ETA：把采样窗口整体后移，再重置采样
      const pausedFor = task.pausedAt ? Date.now() - task.pausedAt : 0
      task.startedAt += pausedFor
      task.samples = [{ t: Date.now(), current: task.current }]
      task.pausedAt = undefined
      task.status = 'running'
    }
    task.updatedAt = Date.now()
    return true
  }

  setCancelHandler(id: string, handler: () => void): void {
    const task = this.tasks.get(id)
    if (task) task.cancelHandler = handler
  }

  setPauseHandler(id: string, handler: (paused: boolean) => void): void {
    const task = this.tasks.get(id)
    if (task) task.pauseHandler = handler
  }

  get(id: string): TaskSnapshot | null {
    const task = this.tasks.get(id)
    return task ? this.snapshot(task) : null
  }

  list(): TaskSnapshot[] {
    this.prune()
    return [...this.tasks.values()]
      .sort((a, b) => {
        const rank = (s: TaskStatus): number =>
          s === 'running' ? 0 : s === 'paused' ? 1 : s === 'failed' ? 2 : 3
        return rank(a.status) - rank(b.status) || b.startedAt - a.startedAt
      })
      .map((t) => this.snapshot(t))
  }

  /** 只留最近 50 条，避免长会话内存无限涨 */
  prune(): void {
    const all = [...this.tasks.values()]
    if (all.length <= 50) return
    all
      .filter((t) => t.status !== 'running' && t.status !== 'paused')
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, all.length - 50)
      .forEach((t) => this.tasks.delete(t.id))
  }

  private snapshot(task: TaskInternal): TaskSnapshot {
    return {
      id: task.id,
      kind: task.kind,
      title: task.title,
      status: task.status,
      current: task.current,
      total: task.total,
      detail: task.detail,
      startedAt: task.startedAt,
      updatedAt: task.updatedAt,
      speedPerSec: task.speedPerSec,
      etaSec: task.etaSec,
      failedItems: [...task.failedItems],
      pausable: task.pausable,
      cancellable: task.cancellable,
      error: task.error
    }
  }
}

export const taskRegistry = new TaskRegistry()
