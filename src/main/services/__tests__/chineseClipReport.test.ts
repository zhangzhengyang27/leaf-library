import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * E-20：同一 50 图/20 查询 manifest 上的真实 Chinese-CLIP 基线。
 * 报告由 `python scripts/ai-probe/eval-chinese-clip.py` 生成（ONNX CPU），
 * 本测试锁定指标，防止换模型/改预处理后悄悄退化。
 */
const report = JSON.parse(
  readFileSync(join(process.cwd(), 'e2e/fixtures/ai-eval/chinese-clip-report.json'), 'utf8')
) as {
  model: string
  images: number
  queries: { hits: number; misses: number }
  metrics: { top1: number; top5: number }
  recommendedThreshold: number
  thresholdSweep: Array<{
    threshold: number
    missFalsePositiveRate: number
    hitTop1PassRate: number
  }>
  rows: Array<{ id: string; expect: string | null; top1Category: string; top1Score: number }>
}

describe('E-20 真实 CLIP 固定评估集', () => {
  it('50 图 / 20 查询，有目标 top1 与 top5 均 10/10', () => {
    expect(report.model).toContain('chinese-clip')
    expect(report.images).toBe(50)
    expect(report.queries).toEqual({ hits: 10, misses: 10 })
    expect(report.metrics.top1).toBeGreaterThanOrEqual(0.9)
    expect(report.metrics.top5).toBeGreaterThanOrEqual(0.9)
    for (const row of report.rows.filter((r) => r.expect)) {
      expect(row.top1Category, row.id).toBe(row.expect)
    }
  })
})
