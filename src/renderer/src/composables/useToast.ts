import { h, reactive } from 'vue'
import { NButton } from 'naive-ui'
import { getNaiveMessage } from './naiveFeedback'

/**
 * useToast · 全局命令式提示（D-034：渲染改由 Naive UI 的 NMessageProvider 承担）
 *
 * 保留原调用签名，业务侧 200+ 处调用无需改动：
 *   const toast = useToast()
 *   toast.success('已保存')
 *   toast.error('导出失败', { description: '磁盘已满' })
 *   const id = toast.loading('上传中…'); toast.dismiss(id)
 *
 * 说明：
 * - Naive 的 useMessage() 只能在 Provider 子树的 setup 中获取，而这里的调用点
 *   大量位于事件回调 / 模块级 composable，所以经 naiveFeedback 桥取实例；
 * - state.items 是给单测与旧调用方保留的镜像队列（Provider 未挂载时也能记录）；
 * - 带 action（撤销/重试）的提示在 Naive 消息内容里内嵌一个 NButton 文本按钮。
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
const handles = new Map<number, { destroy: () => void }>()

let seq = 1
/** 每条 toast 的计时状态：悬停暂停时记录剩余时长，移出后按剩余时长继续 */
const timers = new Map<number, { handle: number; due: number; remaining: number }>()

function schedule(id: number, delay: number): void {
  const handle = window.setTimeout(() => dismiss(id), delay)
  timers.set(id, { handle, due: Date.now() + delay, remaining: delay })
}

function buildContent(
  title: string,
  opts: ToastOptions | undefined,
  id: number
): () => ReturnType<typeof h> {
  return () =>
    h('span', { class: 'inline-flex items-center gap-2' }, [
      h('span', title),
      opts?.description ? h('span', { class: 'text-xs opacity-70' }, opts.description) : null,
      opts?.action
        ? h(
            NButton,
            {
              text: true,
              size: 'tiny',
              type: 'primary',
              onClick: () => {
                opts.action?.onClick()
                dismiss(id)
              }
            },
            { default: () => opts.action?.label }
          )
        : null
    ])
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

  const api = getNaiveMessage()
  if (api) {
    const content = buildContent(title, opts, id)
    const options = { duration, keepAliveOnHover: true }
    const handle =
      kind === 'success'
        ? api.success(content, options)
        : kind === 'error'
          ? api.error(content, options)
          : kind === 'warning'
            ? api.warning(content, options)
            : kind === 'loading'
              ? api.loading(content, { duration: 0 })
              : api.info(content, options)
    handles.set(id, handle)
  }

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
  const handle = handles.get(id)
  if (handle) {
    handle.destroy()
    handles.delete(id)
  }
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
