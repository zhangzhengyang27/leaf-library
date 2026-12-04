import { describe, expect, it, afterAll } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'
import { join } from 'path'
import sharp from 'sharp'
import { RASTER_EXTENSIONS } from '@shared/assetTypes'
import { isFfmpegRasterizable, rasterizeWithFfmpeg } from '../ffmpegRaster'
import { getFfmpegPath } from '../ffmpeg'

/**
 * 真跑兜底光栅化：逐个扩展名「我们解码 → sharp 读回」。
 *
 * 夹具改为提交在 fixtures/raster/ 下，不再运行时用 ffmpeg 编码：
 * Windows 的 @ffmpeg-installer 只有 exr 解码器、没有编码器（exr 进不来），
 * 用它现造夹具会让「有没有编码器」冒充「有没有解码能力」。夹具是 64×48 纯色图，
 * exr 为无压缩 HALF 三通道，其余由 ffmpeg 编码。
 *
 * 这条用例是 RASTER_EXTENSIONS 的入场券：往里塞一个 ffmpeg 解不了的格式，
 * 解码用例就会红（历史上 `.hdr` 正是这样被验出现实里没通道）。
 */
const FIXTURES = fileURLToPath(new URL('./fixtures/raster/', import.meta.url))
const SRC = { w: 64, h: 48 }

const fixtures: Record<string, string> = {}
const missing: string[] = []
for (const ext of RASTER_EXTENSIONS) {
  const p = join(FIXTURES, `sample.${ext}`)
  if (existsSync(p)) fixtures[ext] = p
  else missing.push(ext)
}

let hasFfmpeg = true
try {
  getFfmpegPath()
} catch {
  hasFfmpeg = false
}

const dir = mkdtempSync(join(tmpdir(), 'leaf-raster-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('ffmpeg 兜底光栅化', () => {
  it('每个 RASTER 扩展名都有已提交夹具（新增格式必须补夹具）', () => {
    expect(missing).toEqual([])
  })

  it.skipIf(!hasFfmpeg || missing.length > 0)(
    '逐个 RASTER 格式解码回 PNG，尺寸与源图一致',
    async () => {
      for (const [ext, file] of Object.entries(fixtures)) {
        const out = join(dir, `out-${ext}.png`)
        await rasterizeWithFfmpeg(file, out)
        const m = await sharp(out).metadata()
        expect(m.format, ext).toBe('png')
        expect([m.width, m.height], ext).toEqual([SRC.w, SRC.h])
      }
    },
    60000
  )

  it.skipIf(!hasFfmpeg || missing.length > 0)('指定 maxEdge 时缩小并保持宽高比', async () => {
    const out = join(dir, 'small.png')
    await rasterizeWithFfmpeg(fixtures.tga, out, 32)
    const m = await sharp(out).metadata()
    expect([m.width, m.height]).toEqual([32, 24])
  })

  it('RASTER 白名单全部命中该档（单一真源）', () => {
    for (const e of RASTER_EXTENSIONS) expect(isFfmpegRasterizable(`a.${e}`)).toBe(true)
    expect(isFfmpegRasterizable('a.png')).toBe(false)
  })
})
