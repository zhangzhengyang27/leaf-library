// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { funnelSummary, markFunnel, readFunnel, resetFunnel } from '../onboardingFunnel'

beforeEach(() => {
  localStorage.clear()
  vi.useRealTimers()
})

describe('A-03 首启漏斗', () => {
  it('只记第一次，不重复覆盖', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    markFunnel('import')
    vi.setSystemTime(5000)
    markFunnel('import')
    expect(readFunnel()?.import).toBe(1000)
  })

  it('三个步骤各自落时间点并生成摘要', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    markFunnel('import')
    vi.setSystemTime(4_000)
    markFunnel('search')
    vi.setSystemTime(10_000)
    markFunnel('ai')
    const state = readFunnel()
    expect(state).toMatchObject({ import: 1_000, search: 4_000, ai: 10_000 })
    expect(funnelSummary(state)).toBe('已完成 3/3 · 导入→搜索 3s · 搜索→AI 6s')
  })

  it('reset 后回到未开始', () => {
    markFunnel('import')
    resetFunnel()
    expect(readFunnel()).toBeNull()
    expect(funnelSummary(null)).toContain('尚未开始')
  })
})
