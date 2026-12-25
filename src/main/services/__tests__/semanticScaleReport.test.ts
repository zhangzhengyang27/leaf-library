import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** D-05：1k/1万/5万受控标注集的阈值报告必须可复现、三档齐全 */
const report = JSON.parse(
  readFileSync(join(process.cwd(), 'e2e/fixtures/ai-eval/semantic-scale-report.json'), 'utf8')
) as {
  seed: number
  queries: { hits: number; misses: number }
  scales: Array<{
    size: number
    recommended: number
    recommendedTop1: number
    recommendedFalsePositive: number
    rows: Array<{ threshold: number; top1: number; missFalsePositive: number }>
  }>
}

describe('D-05 语义阈值规模报告', () => {
  it('三档库规模齐全且各有完整阈值扫描', () => {
    expect(report.seed).toBe(20261205)
    expect(report.queries).toEqual({ hits: 20, misses: 20 })
    expect(report.scales.map((s) => s.size)).toEqual([1000, 10000, 50000])
    for (const s of report.scales) {
      expect(s.rows.length).toBeGreaterThanOrEqual(8)
      expect(s.recommended).toBeGreaterThan(0)
      expect(s.recommendedTop1).toBeGreaterThanOrEqual(0.9)
      expect(s.recommendedFalsePositive).toBeLessThanOrEqual(0.05)
    }
  })

  it('0.40 召回线在 5 万库上仍不误放（受控集）', () => {
    const big = report.scales.find((s) => s.size === 50000)!
    const atDefault = big.rows.find((r) => r.threshold === 0.4)!
    expect(atDefault.top1).toBe(1)
    expect(atDefault.missFalsePositive).toBe(0)
  })
})
