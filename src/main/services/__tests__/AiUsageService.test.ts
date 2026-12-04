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
  getAiPricing,
  getAiUsageSummary,
  recordAiUsage,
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

  it('保留最近 1000 条，清空后归零', () => {
    for (let i = 0; i < 1005; i++) recordAiUsage(entry(i))
    expect(getAiUsageSummary().calls).toBe(1000)
    clearAiUsage()
    expect(getAiUsageSummary().calls).toBe(0)
  })

  it('非法单价被拒且不覆盖旧值', () => {
    setAiPricing({ inputPerMillion: 2, outputPerMillion: 8 })
    expect(setAiPricing({ inputPerMillion: -1, outputPerMillion: 8 }).ok).toBe(false)
    expect(getAiPricing()).toEqual({ inputPerMillion: 2, outputPerMillion: 8 })
  })
})
