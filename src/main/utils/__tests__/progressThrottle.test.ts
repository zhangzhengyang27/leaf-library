// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { throttleProgress } from '../progressThrottle'

type P = { phase: 'copy' | 'done'; current: number }
const emit = vi.fn((_p: P): void => {})

describe('审查 2026-12-17 · 进度节流', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    emit.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('首条立即送达，窗口内合并，定时器补发最后一条', () => {
    const push = throttleProgress<P>(emit, 50)
    push({ phase: 'copy', current: 1 })
    push({ phase: 'copy', current: 2 })
    push({ phase: 'copy', current: 3 })
    expect(emit).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith({ phase: 'copy', current: 3 })
  })

  it('阶段切换与 force 立即送达并取消挂起定时器', () => {
    const push = throttleProgress<P>(emit, 50)
    push({ phase: 'copy', current: 1 })
    push({ phase: 'copy', current: 2 }) // 挂起
    push({ phase: 'done', current: 2 }, true)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith({ phase: 'done', current: 2 })
    vi.advanceTimersByTime(100)
    expect(emit).toHaveBeenCalledTimes(2) // 挂起项已被取消，不重复补发
  })

  it('无回调时返回空操作不抛', () => {
    const push = throttleProgress<P>(undefined)
    expect(() => push({ phase: 'copy', current: 1 })).not.toThrow()
  })
})
