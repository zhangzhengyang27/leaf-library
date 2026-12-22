import { describe, expect, it, afterAll } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'
import { join } from 'path'
import sharp from 'sharp'
import { ThumbnailService } from '../ThumbnailService'

/** jxl / hdr / dds 走专用解码档后的缩略图落盘回归（真跑各解码库） */
const work = mkdtempSync(join(tmpdir(), 'leaf-thumbs-exotic-'))
const svc = new ThumbnailService(join(work, 'thumbs'))
const RASTER_FIXTURES = fileURLToPath(
  new URL('../../utils/__tests__/fixtures/raster/', import.meta.url)
)
const EXOTIC_FIXTURES = fileURLToPath(
  new URL('../../utils/__tests__/fixtures/exotic/', import.meta.url)
)

afterAll(() => rmSync(work, { recursive: true, force: true }))

async function expectGradientJpeg(path: string): Promise<void> {
  const meta = await sharp(path).metadata()
  expect(meta.format).toBe('jpeg')
  expect([meta.width, meta.height]).toEqual([64, 48])
  const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true })
  const px = (x: number, y: number): [number, number, number] => {
    const i = (y * info.width + x) * info.channels
    return [data[i], data[i + 1], data[i + 2]]
  }
  // 夹具是 x→红、y→绿的渐变：确认解码没有倒置/翻转
  expect(px(62, 24)[0]).toBeGreaterThan(px(1, 24)[0] + 60)
  expect(px(32, 46)[1]).toBeGreaterThan(px(32, 1)[1] + 60)
}

describe('ThumbnailService 接 jxl / hdr / dds 解码档', () => {
  it('jxl 生成两级 JPEG 且方向/渐变正确', async () => {
    const { thumb, preview } = await svc.ensure('photo-jxl', join(EXOTIC_FIXTURES, 'sample.jxl'))
    expect(existsSync(thumb)).toBe(true)
    expect(existsSync(preview)).toBe(true)
    await expectGradientJpeg(preview)
    await expectGradientJpeg(thumb)
  })

  it('hdr 经色调映射生成两级 JPEG', async () => {
    const { thumb, preview } = await svc.ensure('photo-hdr', join(EXOTIC_FIXTURES, 'sample.hdr'))
    expect(existsSync(thumb)).toBe(true)
    expect(existsSync(preview)).toBe(true)
    await expectGradientJpeg(preview)
    await expectGradientJpeg(thumb)
  })

  it('dds 走 ffmpeg 兜底生成两级 JPEG', async () => {
    const { thumb, preview } = await svc.ensure('photo-dds', join(RASTER_FIXTURES, 'sample.dds'))
    expect(existsSync(thumb)).toBe(true)
    expect(existsSync(preview)).toBe(true)
    await expectGradientJpeg(preview)
    await expectGradientJpeg(thumb)
  })
})
