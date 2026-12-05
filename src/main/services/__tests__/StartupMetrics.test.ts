import { describe, expect, it } from 'vitest'
import { getStartupMetrics, markStartup, startupSummary } from '../StartupMetrics'

describe('H-08 启动打点', () => {
  it('记录里程碑且毫秒单调不减', () => {
    markStartup('test-a')
    markStartup('test-b')
    const metrics = getStartupMetrics()
    expect(metrics.totalMs).toBeGreaterThanOrEqual(0)
    expect(metrics.marks[0]?.name).toBe('process-start')
    const names = metrics.marks.map((m) => m.name)
    expect(names).toContain('test-a')
    expect(names).toContain('test-b')
    const a = metrics.marks.find((m) => m.name === 'test-a')!
    const b = metrics.marks.find((m) => m.name === 'test-b')!
    expect(b.ms).toBeGreaterThanOrEqual(a.ms)
    expect(startupSummary()).toContain('test-a=')
  })
})
