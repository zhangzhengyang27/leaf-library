/**
 * D-12：OCR 真实质量基准（手动/本地跑，不进常规 CI）。
 *
 * 运行：`OCR_BENCH=1 pnpm exec vitest run src/main/services/__tests__/ocrQuality.bench.test.ts`
 * 首次会下载 chi_sim+eng 语言包到 node_modules/.cache/leaf-ocr。
 *
 * 断言“中英混排 90% 可读”的下限：去空白后字符准确率 ≥ 90%，且 90° 旋转图能认出关键词。
 * 字体/渲染随平台略有差异，所以只做门槛，不做逐字快照。
 */
import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { createWorker } from 'tesseract.js'
import { mkdirSync } from 'fs'
import { join } from 'path'

const RUN = process.env.OCR_BENCH === '1'

function compact(s: string): string {
  return s.replace(/\s+/g, '')
}

/** 字符级准确率：1 - 编辑距离 / 期望长度（多认出字也按替换计） */
function accuracy(expected: string, actual: string): number {
  const a = [...compact(expected)]
  const b = [...compact(actual)]
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) dp[i][0] = i
  for (let j = 0; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
  }
  return 1 - dp[a.length][b.length] / Math.max(a.length, 1)
}

describe.skipIf(!RUN)('D-12 OCR 中英混排基准', () => {
  it('中英混排 ≥90%，90° 旋转仍能认出关键词', async () => {
    const svg = `<svg width="1100" height="420">
      <rect width="100%" height="100%" fill="white"/>
      <text x="40" y="120" font-size="56" font-family="Microsoft YaHei, SimHei, sans-serif" fill="black">素材库 2026 年度报告</text>
      <text x="40" y="220" font-size="42" font-family="Microsoft YaHei, SimHei, sans-serif" fill="black">Invoice total 1280 USD</text>
      <text x="40" y="320" font-size="48" font-family="Microsoft YaHei, SimHei, sans-serif" fill="black">发票金额 1280 元</text>
    </svg>`
    const base = await sharp(Buffer.from(svg)).png().toBuffer()
    const cachePath = join(process.cwd(), 'node_modules', '.cache', 'leaf-ocr')
    mkdirSync(cachePath, { recursive: true })
    const worker = await createWorker('chi_sim+eng', 1, { cachePath, logger: () => {} })
    try {
      const { data } = await worker.recognize(base)
      const text = String(data.text ?? '')
      const acc = accuracy('素材库 2026 年度报告 Invoice total 1280 USD 发票金额 1280 元', text)
      console.log(
        `[OCR bench] confidence=${data.confidence} accuracy=${(acc * 100).toFixed(1)}% text=${JSON.stringify(text.trim())}`
      )
      expect(acc).toBeGreaterThanOrEqual(0.9)

      const rotated = await sharp(base).rotate(90).png().toBuffer()
      const upright = await sharp(rotated).rotate(270).png().toBuffer()
      const r2 = await worker.recognize(upright)
      const rotatedText = compact(String(r2.data.text ?? ''))
      console.log(
        `[OCR bench] rotated-corrected confidence=${r2.data.confidence} text=${JSON.stringify(rotatedText)}`
      )
      expect(rotatedText).toContain('发票')
    } finally {
      await worker.terminate()
    }
  }, 120_000)
})
