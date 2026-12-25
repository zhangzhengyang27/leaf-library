import { reactive } from 'vue'

/**
 * useToast · 命令式 Toast（全局单例队列）
 *
 * 用法：
 *   const toast = useToast()
 *   toast.success('已保存')
 *   toast.error('导出失败', { description: '磁盘已满' })
 *   const id = toast.loading('上传中…'); toast.dismiss(id)
 *
 * 渲染端需在 AppShell 挂 <UToastProvider />。
 */
export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastItem {
  id: number
  kind: 'success' | 'error' | 'info' | 'warning' | 'loading'
  title: string
  description?: string
  /** 存活时长 ms；0 = 手动关闭 */
  duration: number
  /** 可选动作按钮（如「撤销」） */
  action?: ToastAction
}

interface ToastOptions {
  description?: string
  duration?: number
  action?: ToastAction
}

const state = reactive<{ items: ToastItem[] }>({ items: [] })

let seq = 1
/** 每条 toast 的计时状态：悬停暂停时记录剩余时长，移出后按剩余时长继续 */
const timers = new Map<number, { handle: number; due: number; remaining: number }>()

function schedule(id: number, delay: number): void {
  const handle = window.setTimeout(() => dismiss(id), delay)
  timers.set(id, { handle, due: Date.now() + delay, remaining: delay })
}

function push(
  kind: ToastItem['kind'],
  title: string,
  opts?: ToastOptions,
  defaultDuration = 3000
): number {
  const id = seq++
  const duration = opts?.duration ?? defaultDuration
  state.items.push({
    id,
    kind,
    title,
    description: opts?.description,
    duration,
    action: opts?.action
  })
  if (duration > 0) {
    schedule(id, duration)
  }
  return id
}

/** 指针悬停在 toast 上时暂停倒计时（读长错误文案不被抢走） */
export function pause(id: number): void {
  const t = timers.get(id)
  if (!t || t.handle === 0) return
  window.clearTimeout(t.handle)
  timers.set(id, { handle: 0, due: 0, remaining: Math.max(0, t.due - Date.now()) })
}

/** 指针移出后按剩余时长继续倒计时 */
export function resume(id: number): void {
  const t = timers.get(id)
  if (!t || t.handle !== 0) return
  schedule(id, t.remaining)
}

export function dismiss(id: number): void {
  const t = timers.get(id)
  if (t) {
    if (t.handle !== 0) window.clearTimeout(t.handle)
    timers.delete(id)
  }
  const i = state.items.findIndex((item) => item.id === id)
  if (i >= 0) state.items.splice(i, 1)
}

export interface ToastApi {
  items: ToastItem[]
  success: (title: string, opts?: ToastOptions) => number
  error: (title: string, opts?: ToastOptions) => number
  warning: (title: string, opts?: ToastOptions) => number
  info: (title: string, opts?: ToastOptions) => number
  loading: (title: string, opts?: ToastOptions) => number
  dismiss: (id: number) => void
  pause: (id: number) => void
  resume: (id: number) => void
}

export function useToast(): ToastApi {
  return {
    items: state.items,
    success: (t: string, o?: ToastOptions) => push('success', t, o),
    error: (t: string, o?: ToastOptions) => push('error', t, o, 4500),
    warning: (t: string, o?: ToastOptions) => push('warning', t, o, 4000),
    info: (t: string, o?: ToastOptions) => push('info', t, o),
    loading: (t: string, o?: ToastOptions) => push('loading', t, o, 0),
    dismiss,
    pause,
    resume
  }
}
