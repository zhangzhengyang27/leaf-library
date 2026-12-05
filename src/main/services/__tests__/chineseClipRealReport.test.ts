import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * E-20 真实照片集：50 张 Wikimedia Commons 照片（5 类×10），
 * 报告由 `LEAF_AI_EVAL_DIR=... python scripts/ai-probe/eval-chinese-clip.py` 生成。
 */
const report = JSON.parse(
  readFileSync(join(process.cwd(), 'e2e/fixtures/ai-eval-real/chinese-clip-report.json'), 'utf8')
) as {
  model: string
  images: number
  queries: { hits: number; misses: number }
  metrics: { top1: number; top5: number }
  recommendedThreshold: number
  thresholdSweep: Array<{ threshold: number; missFalsePositiveRate: number; hitTop1PassRate: number }>
  rows: Array<{ id: string; expect: string | null; top1Category: string; top1Score: number }>
}

describe('E-20 真实照片 CLIP 评估集', () => {
  it('50 张真实照片，有目标查询 top1/top5 均为 10/10', () => {
    expect(report.images).toBe(50)
    expect(report.queries).toEqual({ hits: 10, misses: 10 })
    expect(report.metrics.top1).toBe(1)
    expect(report.metrics.top5).toBe(1)
  })

  it('0.41 默认线：10 个无目标查询零误放，10 个有目标全部保留', () => {
    const atDefault = report.thresholdSweep.find((s) => s.threshold === 0.41)!
    expect(atDefault.missFalsePositiveRate).toBe(0)
    expect(atDefault.hitTop1PassRate).toBe(1)
    const minHit = Math.min(
      ...report.rows.filter((r) => r.expect).map((r) => r.top1Score)
    )
    const maxMiss = Math.max(
      ...report.rows.filter((r) => !r.expect).map((r) => r.top1Score)
    )
    expect(minHit).toBeGreaterThan(0.41)
    expect(maxMiss).toBeLessThan(0.41)
  })
})
