// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import { getFfmpegPath } from '../../utils/ffmpeg'
import {
  MediaToolCancelledError,
  buildAudioTranscodeArgs,
  buildFrameExtractArgs,
  buildMetadataStripArgs,
  buildVideoCompressArgs,
  buildVideoToGifArgs,
  cleanImageMetadata,
  compressImage,
  compressVideo,
  convertVideoToGif,
  detectExifTool,
  detectExifToolInfo,
  extractAudioFromVideo,
  extractVideoFrame,
  isMediaToolCancelled,
  resetExifToolCacheForTests,
  resizeImage,
  setPreferredExifToolPath,
  shouldUseExifToolLossless,
  stripMediaMetadata,
  transcodeAudio
} from '../MediaToolService'

const execFileAsync = promisify(execFile)

const dirs: string[] = []
function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-media-tool-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  // Windows 上 sharp 读取 metadata 后文件句柄释放略有延迟，清理时带重试避免 EBUSY
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

describe('FFmpeg 参数构造（纯函数）', () => {
  it('元数据清理：流拷贝并丢弃元数据与章节', () => {
    const args = buildMetadataStripArgs('in.mp4', 'out.mp4')
    expect(args).toContain('-i')
    expect(args).toContain('in.mp4')
    expect(args.slice(args.indexOf('-map_metadata'))).toEqual([
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-c',
      'copy',
      'out.mp4'
    ])
  })

  it('视频压缩：H.264 默认带 faststart 与最大高度缩放', () => {
    const args = buildVideoCompressArgs('in.mov', 'out.mp4', {
      codec: 'h264',
      crf: 23,
      maxHeight: 720
    })
    expect(args).toContain('libx264')
    expect(args[args.indexOf('-crf') + 1]).toBe('23')
    expect(args[args.indexOf('-vf') + 1]).toBe("scale=-2:'min(720,ih)'")
    expect(args).toContain('+faststart')
    expect(args[args.length - 1]).toBe('out.mp4')
  })

  it('视频压缩：H.265 带 hvc1 标签，VP9 输出 WebM 使用 libvpx-vp9', () => {
    const hevc = buildVideoCompressArgs('in.mp4', 'out.mp4', { codec: 'hevc', crf: 28 })
    expect(hevc).toContain('libx265')
    expect(hevc[hevc.indexOf('-tag:v') + 1]).toBe('hvc1')
    expect(hevc).not.toContain('-vf')

    const vp9 = buildVideoCompressArgs('in.mp4', 'out.webm', { codec: 'vp9', crf: 30 })
    expect(vp9).toContain('libvpx-vp9')
    expect(vp9).toContain('libopus')
    expect(vp9).not.toContain('+faststart')
  })

  it('视频压缩：CRF 越界会被钳制到 12–40', () => {
    const low = buildVideoCompressArgs('in.mp4', 'out.mp4', { codec: 'h264', crf: 1 })
    expect(low[low.indexOf('-crf') + 1]).toBe('12')
    const high = buildVideoCompressArgs('in.mp4', 'out.mp4', { codec: 'h264', crf: 99 })
    expect(high[high.indexOf('-crf') + 1]).toBe('40')
  })

  it('音频转码：按目标格式选择编码器与码率，无损格式不写码率', () => {
    const mp3 = buildAudioTranscodeArgs('in.wav', 'out.mp3', { format: 'mp3' })
    expect(mp3).toContain('-vn')
    expect(mp3).toContain('libmp3lame')
    expect(mp3[mp3.indexOf('-b:a') + 1]).toBe('192k')

    const m4a = buildAudioTranscodeArgs('in.wav', 'out.m4a', { format: 'm4a', bitrateKbps: 320 })
    expect(m4a).toContain('aac')
    expect(m4a[m4a.indexOf('-b:a') + 1]).toBe('320k')
    expect(m4a).toContain('+faststart')

    const ogg = buildAudioTranscodeArgs('in.wav', 'out.ogg', { format: 'ogg', bitrateKbps: 10 })
    expect(ogg).toContain('libopus')
    expect(ogg[ogg.indexOf('-b:a') + 1]).toBe('32k')

    const flac = buildAudioTranscodeArgs('in.wav', 'out.flac', { format: 'flac' })
    expect(flac).toContain('flac')
    expect(flac).not.toContain('-b:a')

    const wav = buildAudioTranscodeArgs('in.mp3', 'out.wav', { format: 'wav' })
    expect(wav).toContain('pcm_s16le')
  })

  it('视频截帧：-ss 在前、单帧输出、不带元数据', () => {
    const args = buildFrameExtractArgs('in.mp4', 'out.jpg', { timeSeconds: 3.5, format: 'jpg' })
    expect(args[args.indexOf('-ss') + 1]).toBe('3.5')
    expect(args).toContain('-frames:v')
    expect(args[args.indexOf('-frames:v') + 1]).toBe('1')
    expect(args).toContain('-map_metadata')
    expect(args[args.length - 1]).toBe('out.jpg')
  })

  it('视频转 GIF：两遍调色板滤镜与时长裁剪', () => {
    const args = buildVideoToGifArgs('in.mp4', 'out.gif', {
      fps: 12,
      width: 480,
      startSeconds: 2,
      durationSeconds: 5
    })
    expect(args[args.indexOf('-ss') + 1]).toBe('2')
    expect(args[args.indexOf('-t') + 1]).toBe('5')
    expect(args).toContain('-an')
    const filter = args[args.indexOf('-vf') + 1]
    expect(filter).toContain('fps=12')
    expect(filter).toContain('scale=480:-1')
    expect(filter).toContain('palettegen')
    expect(filter).toContain('paletteuse')
    expect(args).toContain('-loop')
    expect(args[args.length - 1]).toBe('out.gif')
  })
})

describe('Sharp 图片处理（真实文件）', () => {
  it('compressImage：转 WebP 并限制最长边、不放大、剥离 EXIF', async () => {
    const dir = makeDir()
    const input = join(dir, 'in.jpg')
    const output = join(dir, 'out.webp')
    await sharp({ create: { width: 200, height: 100, channels: 3, background: '#3366cc' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(input)

    // 原图 200x100 带 orientation=6：先按 EXIF 摆正为 100x200，再限制最长边为 120 → 60x120
    const result = await compressImage(input, output, { format: 'webp', quality: 70, maxEdge: 120 })
    expect(result.width).toBe(60)
    expect(result.height).toBe(120)
    expect(result.bytes).toBeGreaterThan(0)
    const meta = await sharp(readFileSync(output)).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.exif).toBeUndefined()
  })

  it('resizeImage：默认不放大，允许放大时按最长边放大', async () => {
    const dir = makeDir()
    const input = join(dir, 'in.png')
    await sharp({ create: { width: 100, height: 50, channels: 3, background: '#fff' } })
      .png()
      .toFile(input)

    const kept = await resizeImage(input, join(dir, 'keep.png'), {
      mode: 'max-edge',
      value: 200
    })
    expect([kept.width, kept.height]).toEqual([100, 50])

    const up = await resizeImage(input, join(dir, 'up.png'), {
      mode: 'max-edge',
      value: 200,
      allowUpscale: true
    })
    expect([up.width, up.height]).toEqual([200, 100])

    const half = await resizeImage(input, join(dir, 'half.png'), { mode: 'percent', value: 50 })
    expect([half.width, half.height]).toEqual([50, 25])
  })

  it('cleanImageMetadata：按 EXIF 方向摆正并去掉 EXIF', async () => {
    const dir = makeDir()
    const input = join(dir, 'in.jpg')
    const output = join(dir, 'out.jpg')
    await sharp({ create: { width: 40, height: 20, channels: 3, background: '#ff0000' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(input)
    const before = await sharp(readFileSync(input)).metadata()
    expect(before.orientation).toBe(6)

    const result = await cleanImageMetadata(input, output)
    expect(result.width).toBe(20)
    expect(result.height).toBe(40)
    // 方向非 1：即使装了 ExifTool 也必须走 Sharp 重编码把方向烘焙进像素
    expect(result.mode).toBe('sharp')
    const after = await sharp(readFileSync(output)).metadata()
    expect(after.exif).toBeUndefined()
    expect(after.orientation).toBeUndefined()
  })

  it('取消信号：已中止的 signal 直接抛 MediaToolCancelledError 且不产出文件', async () => {
    const dir = makeDir()
    const input = join(dir, 'in.jpg')
    const output = join(dir, 'out.webp')
    await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } })
      .jpeg()
      .toFile(input)
    const controller = new AbortController()
    controller.abort()
    await expect(
      compressImage(input, output, { format: 'webp', quality: 80 }, controller.signal)
    ).rejects.toBeInstanceOf(MediaToolCancelledError)
    expect(isMediaToolCancelled(new MediaToolCancelledError())).toBe(true)
    expect(isMediaToolCancelled(new Error('other'))).toBe(false)
  })
})

describe('ExifTool 探测与无损判定', () => {
  afterEach(() => {
    delete process.env.LEAF_EXIFTOOL_PATH
    setPreferredExifToolPath(null)
    resetExifToolCacheForTests()
  })

  it('shouldUseExifToolLossless：仅未记录方向或方向为 1 时允许无损剥离', () => {
    expect(shouldUseExifToolLossless(undefined)).toBe(true)
    expect(shouldUseExifToolLossless(1)).toBe(true)
    for (const orientation of [2, 3, 4, 5, 6, 7, 8]) {
      expect(shouldUseExifToolLossless(orientation)).toBe(false)
    }
  })

  it('detectExifTool 优先识别 LEAF_EXIFTOOL_PATH 并缓存结果', async () => {
    const dir = makeDir()
    const fake = join(dir, process.platform === 'win32' ? 'exiftool.exe' : 'exiftool')
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .png()
      .toFile(fake)
    process.env.LEAF_EXIFTOOL_PATH = fake
    resetExifToolCacheForTests()
    await expect(detectExifTool()).resolves.toBe(fake)
    delete process.env.LEAF_EXIFTOOL_PATH
    // 进程级缓存：移除环境变量后不带 force 仍返回上次探测结果
    await expect(detectExifTool()).resolves.toBe(fake)
    resetExifToolCacheForTests()
  })

  it('设置指定的 ExifTool 路径优先于环境变量，并标记来源', async () => {
    const dir = makeDir()
    const name = process.platform === 'win32' ? 'exiftool.exe' : 'exiftool'
    const fromSettings = join(dir, `settings-${name}`)
    const fromEnv = join(dir, `env-${name}`)
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .png()
      .toFile(fromSettings)
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } })
      .png()
      .toFile(fromEnv)
    process.env.LEAF_EXIFTOOL_PATH = fromEnv
    setPreferredExifToolPath(fromSettings)
    await expect(detectExifToolInfo()).resolves.toEqual({
      path: fromSettings,
      source: 'settings'
    })
    // 带引号的 Windows 路径也能识别；同一路径不重复失效
    setPreferredExifToolPath(`"${fromSettings}"`)
    await expect(detectExifToolInfo()).resolves.toEqual({
      path: fromSettings,
      source: 'settings'
    })
    // 不存在的指定路径不生效，自动回退到环境变量来源
    setPreferredExifToolPath(join(dir, 'missing-exiftool'))
    await expect(detectExifToolInfo()).resolves.toEqual({ path: fromEnv, source: 'env' })
    // 清空设置路径后继续自动探测环境变量
    setPreferredExifToolPath(null)
    await expect(detectExifToolInfo()).resolves.toEqual({ path: fromEnv, source: 'env' })
  })
})

describe('FFmpeg 真实处理（内置 FFmpeg + 合成样本）', () => {
  it('视频压缩 / 抽帧 / GIF / 提取音频 / 音频转码 / 元数据清理', async () => {
    const dir = makeDir()
    const src = join(dir, 'sample.mp4')
    await execFileAsync(
      getFfmpegPath(),
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=160x120:d=1:r=10',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-shortest',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-metadata',
        'title=secret-title',
        src
      ],
      { windowsHide: true }
    )

    const outH264 = join(dir, 'h264.mp4')
    const compressed = await compressVideo(src, outH264, { codec: 'h264', crf: 28, maxHeight: 60 })
    expect(compressed.bytes).toBeGreaterThan(0)

    const outHevc = join(dir, 'hevc.mp4')
    expect((await compressVideo(src, outHevc, { codec: 'hevc', crf: 30 })).bytes).toBeGreaterThan(0)

    const outVp9 = join(dir, 'vp9.webm')
    expect((await compressVideo(src, outVp9, { codec: 'vp9', crf: 34 })).bytes).toBeGreaterThan(0)

    const framePath = join(dir, 'frame.jpg')
    const frame = await extractVideoFrame(src, framePath, { timeSeconds: 0.2, format: 'jpg' })
    expect(frame.width).toBe(160)
    expect(frame.height).toBe(120)
    expect(frame.bytes).toBeGreaterThan(0)

    const gifPath = join(dir, 'preview.gif')
    const gif = await convertVideoToGif(src, gifPath, {
      fps: 5,
      width: 120,
      startSeconds: 0,
      durationSeconds: 0.6
    })
    expect(gif.bytes).toBeGreaterThan(0)
    const gifMeta = await sharp(readFileSync(gifPath)).metadata()
    expect(gifMeta.format).toBe('gif')
    expect(gifMeta.width).toBe(120)

    const mp3Path = join(dir, 'audio.mp3')
    expect(
      (await extractAudioFromVideo(src, mp3Path, { format: 'mp3', bitrateKbps: 128 })).bytes
    ).toBeGreaterThan(0)
    const wavPath = join(dir, 'audio.wav')
    expect((await transcodeAudio(mp3Path, wavPath, { format: 'wav' })).bytes).toBeGreaterThan(0)

    const cleanPath = join(dir, 'clean.mp4')
    expect((await stripMediaMetadata(src, cleanPath)).bytes).toBeGreaterThan(0)
  }, 60_000)
})
