/**
 * D-16：相似图鲁棒性基线（裁剪 / 翻转 / 水印 / 调色）。
 *
 * 全部图像用 sharp 现场生成，不依赖测试夹具；标定“四朝向规范 pHash”在常见二次
 * 加工下的汉明距离，给出召回/误报基线。默认阈值 10，弱召回档 16。
 */
import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { hammingDistance } from '../photoSimilarity'
import { canonicalPhashOf } from '../../utils/canonicalPhash'

const SIZE = 320

function baseSvg(): Buffer {
  return Buffer.from(
    `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f3efe6"/>
      <circle cx="110" cy="120" r="64" fill="#e4572e"/>
      <rect x="180" y="170" width="100" height="70" rx="12" fill="#2e86ab"/>
      <path d="M20 280 L300 250" stroke="#1d3557" stroke-width="14" fill="none"/>
      <text x="40" y="60" font-family="sans-serif" font-size="34" fill="#222">LEAF</text>
    </svg>`
  )
}

/** 与 AssetProcessingService 同一策略：原图/水平/垂直/180° 四朝向取最小哈希 */
const canonicalHash = canonicalPhashOf

describe('D-16 pHash 二次加工鲁棒性', () => {
  it('裁剪/翻转/水印/调色后的距离与召回基线', async () => {
    const base = await sharp(baseSvg()).png().toBuffer()
    const baseHash = await canonicalHash(base)

    const cropped = await sharp(base)
      .extract({ left: 24, top: 24, width: SIZE - 48, height: SIZE - 48 })
      .resize(SIZE, SIZE)
      .png()
      .toBuffer()
    const flipped = await sharp(base).flop().png().toBuffer()
    const watermark = await sharp(base)
      .composite([
        {
          input: Buffer.from(
            `<svg width="${SIZE}" height="${SIZE}"><text x="120" y="300" font-family="sans-serif" font-size="28" fill="#ffffff" fill-opacity="0.55">PREVIEW</text></svg>`
          )
        }
      ])
      .png()
      .toBuffer()
    const tinted = await sharp(base)
      .modulate({ brightness: 1.08, saturation: 1.25 })
      .png()
      .toBuffer()
    const hueShifted = await sharp(base).modulate({ hue: 18 }).png().toBuffer()

    const cases: Array<[string, Buffer, number]> = [
      ['裁剪 15%', cropped, 16],
      ['水平翻转', flipped, 10],
      ['半透明水印', watermark, 10],
      ['亮度/饱和度 +8%/+25%', tinted, 10],
      ['色相偏移 18°', hueShifted, 16]
    ]

    let withinDefault = 0
    for (const [name, buf, limit] of cases) {
      const distance = hammingDistance(baseHash, await canonicalHash(buf))
      console.info(`[D-16] ${name}: hamming=${distance}`)
      expect(distance, `${name} 距离过大`).toBeLessThanOrEqual(limit)
      if (distance <= 10) withinDefault += 1
    }
    console.info(`[D-16] 默认阈值 10 内 ${withinDefault}/${cases.length}`)
    // 基线：翻转/水印/调色应落在默认阈值内；裁剪允许到 16 的弱召回档。
    expect(withinDefault).toBeGreaterThanOrEqual(3)
  }, 30_000)
})
