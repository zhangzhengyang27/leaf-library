import { afterEach, describe, expect, it } from 'vitest'
import {
  getFfmpegPath,
  parseFfmpegCapabilities,
  resetFfmpegCacheForTests
} from '../ffmpeg'

const ORIGINAL = process.env.LEAF_FFMPEG_PATH
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.LEAF_FFMPEG_PATH
  else process.env.LEAF_FFMPEG_PATH = ORIGINAL
  resetFfmpegCacheForTests()
})

describe('F-08 FFmpeg 定位与能力', () => {
  it('LEAF_FFMPEG_PATH 存在时优先使用（可替换版本冻结的打包 ffmpeg）', () => {
    process.env.LEAF_FFMPEG_PATH = process.execPath
    resetFfmpegCacheForTests()
    expect(getFfmpegPath()).toBe(process.execPath)
  })

  it('解析真实 FFmpeg 能力行：4.4 + libaom + dav1d + zscale/tonemap', () => {
    const caps = parseFfmpegCapabilities(
      'ffmpeg',
      'ffmpeg version 4.4-static https://johnvansickle.com/ffmpeg/',
      ' V....D libaom-av1           libaom AV1 (codec av1)',
      ' V....D libdav1d            libdav1d AV1 decoder (codec av1)',
      ' ... zscale            V->V       Apply resizing, colorspace and bit depth conversion.\n ... tonemap           V->V       Conversion to/from different dynamic ranges.'
    )
    expect(caps.version).toBe('4.4-static')
    expect(caps.av1Decode).toBe(true)
    expect(caps.av1Encode).toBe(true)
    expect(caps.hdrTonemap).toBe(true)
  })

  it('缺少解码器/滤镜时如实报 false，不按版本号猜', () => {
    const caps = parseFfmpegCapabilities('ffmpeg', 'ffmpeg version 6.1', '', ' h264', ' scale')
    expect(caps.av1Decode).toBe(false)
    expect(caps.av1Encode).toBe(false)
    expect(caps.hdrTonemap).toBe(false)
  })
})
