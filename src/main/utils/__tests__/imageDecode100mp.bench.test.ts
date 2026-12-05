/**
 * H-07：100MP × 100 张解码压测（默认跳过，手动/发布前跑）。
 *
 * 目的不是测吞吐，而是验证 `withImageDecode` 的全局并发闸能把 100MP 解码
 * 压在固定并发内，不把进程内存打爆。合成图是纯色 JPEG（文件很小，解码后
 * 仍是 10000×10000×3 ≈ 286MB/张），正好压 libvips 的峰值。
 *
 *   $env:IMAGE_BENCH='1'
 *   pnpm exec vitest run src/main/utils/__tests__/imageDecode100mp.bench.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { withImageDecode } from '../decodeSemaphore'

const suite = process.env.IMAGE_BENCH === '1' ? describe : describe.skip
const COUNT = Math.max(1, Number(process.env.IMAGE_BENCH_COUNT ?? 100))
const root = mkdtempSync(join(tmpdir(), 'leaf-100mp-'))
const file = join(root, '100mp.jpg')

suite(`H-07 ${COUNT} 张 100MP 解码`, () => {
  beforeAll(async () => {
    await sharp({
      create: { width: 10_000, height: 10_000, channels: 3, background: '#336699' }
    })
      .jpeg({ quality: 50 })
      .toFile(file)
    console.info(`[H-07] 合成图 ${(statSync(file).size / 1024).toFixed(0)}KB`)
  }, 120_000)

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it(
    '并发闸下全部解码成功，RSS 峰值 < 4GB',
    async () => {
      let peakRss = 0
      const sample = (): void => {
        peakRss = Math.max(peakRss, process.memoryUsage().rss)
      }
      const t0 = performance.now()
      await Promise.all(
        Array.from({ length: COUNT }, () =>
          withImageDecode(async () => {
            // 不 resize：强制 libvips 全分辨率解码（10k×10k×3 ≈ 286MB/张）
            const out = await sharp(file).raw().toBuffer()
            sample()
            return out.length
          })
        )
      )
      const ms = performance.now() - t0
      console.info(
        `[H-07] ${COUNT} 张完成 ${(ms / 1000).toFixed(1)}s，` +
          `RSS 峰值 ${(peakRss / 1024 / 1024).toFixed(0)}MB`
      )
      expect(peakRss).toBeLessThan(4 * 1024 ** 3)
    },
    600_000
  )
})
