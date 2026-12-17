/**
 * 进度回调节流（审查 2026-12-17 P2）。
 *
 * 逐项回调（如迁移逐文件 onProgress）在万级文件时会推同样数量的 IPC 消息给渲染层。
 * 规则：窗口内合并为最后一条；首条、阶段切换（phase 变化）、force=true（收尾）立即送达；
 * 末尾待发项由定时器补发，保证进度不会停在中间值。
 */
export interface PhaseProgress {
  phase: string
}

export function throttleProgress<T extends PhaseProgress>(
  emit: ((p: T) => void) | undefined,
  windowMs = 50
): (p: T, force?: boolean) => void {
  if (!emit) return () => {}
  let lastAt = 0
  let lastPhase = ''
  let pending: T | null = null
  let timer: NodeJS.Timeout | null = null
  const send = (p: T): void => {
    lastAt = Date.now()
    lastPhase = p.phase
    emit(p)
  }
  return (p, force = false) => {
    const now = Date.now()
    if (force || p.phase !== lastPhase || now - lastAt >= windowMs) {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      pending = null
      send(p)
      return
    }
    pending = p
    if (!timer) {
      timer = setTimeout(
        () => {
          timer = null
          if (pending) {
            const next = pending
            pending = null
            send(next)
          }
        },
        Math.max(1, windowMs - (now - lastAt))
      )
    }
  }
}
