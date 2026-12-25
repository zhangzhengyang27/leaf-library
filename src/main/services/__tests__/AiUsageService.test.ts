import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map<string, string>())
vi.mock('../../db/repos/PrefRepository', () => ({
  prefRepository: {
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => store.set(k, v)
  }
}))

import {
  clearAiUsage,
  getAiBudget,
  getAiLocalOnly,
  getAiPricing,
  getAiUsageSummary,
  recordAiUsage,
  setAiBudget,
  setAiLocalOnly,
  setAiPricing
} from '../AiUsageService'

beforeEach(() => store.clear())

function entry(i: number, ok = true): Parameters<typeof recordAiUsage>[0] {
  return {
    at: 1_700_000_000_000 + i,
    task: i % 2 ? 'vision' : 'text',
    model: 'test-model',
    prompt: 100,
    completion: 20,
    durationMs: 1000,
    ok
  }
}

describe('E-05 AI 用量账本', () => {
  it('汇总调用数/失败数/token/平均延迟', () => {
    recordAiUsage(entry(1))
    recordAiUsage(entry(2, false))
    const s = getAiUsageSummary()
    expect(s).toMatchObject({
      calls: 2,
      failures: 1,
      promptTokens: 200,
      completionTokens: 40,
      avgLatencyMs: 1000
    })
    expect(s.recent[0].at).toBe(1_700_000_000_002)
  })

  it('按单价估算成本；单价为 0 时金额为 0', () => {
    recordAiUsage(entry(1))
    expect(getAiUsageSummary().estimatedCost).toBe(0)
    expect(setAiPricing({ inputPerMillion: 2, outputPerMillion: 8 })).toEqual({ ok: true })
    expect(getAiUsageSummary().estimatedCost).toBeCloseTo(0.00036, 6)
    expect(getAiPricing()).toEqual({ inputPerMillion: 2, outputPerMillion: 8 })
  })

  it('按任务与模型汇总调用数与成本', () => {
    setAiPricing({ inputPerMillion: 2, outputPerMillion: 8 })
    recordAiUsage(entry(1)) // vision
    recordAiUsage(entry(2)) // text
    recordAiUsage(entry(3)) // vision
    const s = getAiUsageSummary()
    expect(s.byTask.vision.calls).toBe(2)
    expect(s.byTask.text.calls).toBe(1)
    expect(s.byTask.vision.estimatedCost).toBeCloseTo(0.00072, 6)
    expect(s.byModel[0].model).toBe('test-model')
    expect(s.byModel[0].calls).toBe(3)
  })

  it('保留最近 1000 条，清空后归零', () => {
    for (let i = 0; i < 1005; i++) recordAiUsage(entry(i))
    expect(getAiUsageSummary().calls).toBe(1000)
    clearAiUsage()
    expect(getAiUsageSummary().calls).toBe(0)
  })

  it('预算为 0 不限额；达到上限后标记超限', () => {
    recordAiUsage(entry(1))
    expect(getAiBudget()).toBe(0)
    expect(getAiUsageSummary().budgetExceeded).toBe(false)
    expect(setAiBudget(-1).ok).toBe(false)
    expect(setAiBudget(0.00036)).toEqual({ ok: true })
    setAiPricing({ inputPerMillion: 2, outputPerMillion: 8 })
    expect(getAiUsageSummary().budgetExceeded).toBe(true)
  })

  it('仅本地处理开关按库持久化', () => {
    expect(getAiLocalOnly()).toBe(false)
    setAiLocalOnly(true)
    expect(getAiLocalOnly()).toBe(true)
    setAiLocalOnly(false)
    expect(getAiLocalOnly()).toBe(false)
  })

  it('非法单价被拒且不覆盖旧值', () => {
    setAiPricing({ inputPerMillion: 2, outputPerMillion: 8 })
    expect(setAiPricing({ inputPerMillion: -1, outputPerMillion: 8 }).ok).toBe(false)
    expect(getAiPricing()).toEqual({ inputPerMillion: 2, outputPerMillion: 8 })
  })
})
