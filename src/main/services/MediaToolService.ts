/**
 * MediaToolService · 图片/音视频处理（工具箱）
 *
 * 约定：只做「输入文件 → 输出文件」的纯文件处理，不碰数据库；产物入库由批处理/IPC 层完成。
 * 底层全部复用开源引擎：
 * - 图片：sharp（libvips），默认不带 withMetadata，因此输出天然剥离 EXIF/XMP/IPTC/GPS；
 * - 音视频：项目内置 @ffmpeg-installer/ffmpeg（FFmpeg），只负责拼参数与执行，
 *   视频压缩用 libx264/libx265/libvpx-vp9，音频转码用 lame/aac/flac/pcm/opus；
 * - 元数据清理：可选的 ExifTool（外部开源工具，开机探测）对方向正常的图片做无损剥离；
 *   未安装 / 方向非 1 / 执行失败时回退 sharp 重新编码（先 rotate() 把 EXIF 方向烘焙进像素）；
 *   音视频走 FFmpeg `-map_metadata -1 -map_chapters -1 -c copy`（不重编码、无损）。
 */
import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { copyFile, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import sharp, { type Sharp } from 'sharp'
import { getFfmpegPath } from '../utils/ffmpeg'
import { withImageDecode } from '../utils/decodeSemaphore'
import type {
  AudioTranscodeOptions,
  ExifToolSource,
  FrameExtractOptions,
  ImageCompressOptions,
  ImageResizeOptions,
  VideoCompressOptions,
  VideoGifOptions
} from '@shared/mediaTools'

const execFileAsync = promisify(execFile)
const FFMPEG_TIMEOUT_MS = 30 * 60_000
const EXIFTOOL_TIMEOUT_MS = 2 * 60_000

export interface ImageResult {
  width: number
  height: number
  bytes: number
}

export type ImageCleanMode = 'exiftool' | 'sharp'

export interface ImageCleanResult extends ImageResult {
  /** exiftool = 无损剥离元数据；sharp = 重编码并烘焙 EXIF 方向 */
  mode: ImageCleanMode
}

export interface MediaFileResult {
  bytes: number
}

/** 任务取消（用户主动取消或后台队列中止）时抛出，上层据此清理输出并标记 cancelled */
export class MediaToolCancelledError extends Error {
  constructor() {
    super('任务已取消')
    this.name = 'MediaToolCancelledError'
  }
}

export function isMediaToolCancelled(error: unknown): boolean {
  if (error instanceof MediaToolCancelledError) return true
  const err = error as { name?: string; code?: string } | null
  return !!err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new MediaToolCancelledError()
}

type SharpOutputFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff'

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function sharpFormatOfExt(filePath: string): SharpOutputFormat | null {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'jpeg'
  if (ext === '.png') return 'png'
  if (ext === '.webp') return 'webp'
  if (ext === '.avif') return 'avif'
  if (ext === '.tif' || ext === '.tiff') return 'tiff'
  return null
}

function encodeImage(pipeline: Sharp, format: SharpOutputFormat, quality: number): Sharp {
  const q = Math.round(clamp(quality, 1, 100))
  switch (format) {
    case 'jpeg':
      return pipeline.jpeg({ quality: q })
    case 'png':
      return pipeline.png({ compressionLevel: 9, effort: 10 })
    case 'webp':
      return pipeline.webp({ quality: q, effort: 4 })
    case 'avif':
      return pipeline.avif({ quality: q, effort: 4 })
    case 'tiff':
      return pipeline.tiff({ compression: 'lzw' })
  }
}

function imageBytes(filePath: string): number {
  return existsSync(filePath) ? statSync(filePath).size : 0
}

async function safeRemove(filePath: string): Promise<void> {
  await rm(filePath, { force: true }).catch(() => {
    /* 清理失败不覆盖原始错误 */
  })
}

async function writeImage(
  pipeline: Sharp,
  outputPath: string,
  signal?: AbortSignal
): Promise<{ width: number; height: number }> {
  throwIfAborted(signal)
  const info = await pipeline.toFile(outputPath)
  throwIfAborted(signal)
  return { width: info.width, height: info.height }
}

// ── ExifTool 可选探测（无损剥离元数据；不随应用打包，需系统安装或通过设置/环境变量指定） ──

export interface ExifToolDetection {
  path: string | null
  source: ExifToolSource
}

let preferredExifToolPath: string | null = null
let exiftoolCache: ExifToolDetection | undefined
let exiftoolDetectPromise: Promise<ExifToolDetection> | null = null

function exiftoolExecutableName(): string {
  return process.platform === 'win32' ? 'exiftool.exe' : 'exiftool'
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

export function resetExifToolCacheForTests(): void {
  exiftoolCache = undefined
  exiftoolDetectPromise = null
}

/** 设置用户在偏好设置中指定的 ExifTool 路径（空值/null 清除，回到自动探测） */
export function setPreferredExifToolPath(path: string | null): void {
  const next = path ? stripWrappingQuotes(path) || null : null
  if (next !== preferredExifToolPath) {
    preferredExifToolPath = next
    resetExifToolCacheForTests()
  }
}

export function getPreferredExifToolPathForTests(): string | null {
  return preferredExifToolPath
}

/**
 * 探测可用的 ExifTool（按优先级）：
 * 1. 设置中指定的路径（支持带引号的 Windows 路径）；
 * 2. `LEAF_EXIFTOOL_PATH` 环境变量；
 * 3. 打包资源 `resources/exiftool/`（如未来随包附带）；
 * 4. 系统 PATH 中的 `exiftool`（执行 `-ver` 验证）。
 * 结果进程级缓存；设置路径变更或强制探测时会失效重算。
 */
export async function detectExifToolInfo(force = false): Promise<ExifToolDetection> {
  if (!force && exiftoolCache !== undefined) return exiftoolCache
  if (!force && exiftoolDetectPromise) return exiftoolDetectPromise

  exiftoolDetectPromise = (async (): Promise<ExifToolDetection> => {
    const candidates: Array<{ path: string; source: ExifToolSource }> = []
    if (preferredExifToolPath) candidates.push({ path: preferredExifToolPath, source: 'settings' })
    const override = stripWrappingQuotes(process.env.LEAF_EXIFTOOL_PATH ?? '')
    if (override) candidates.push({ path: override, source: 'env' })
    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
    if (resourcesPath) {
      candidates.push({
        path: join(resourcesPath, 'exiftool', exiftoolExecutableName()),
        source: 'resources'
      })
    }
    for (const candidate of candidates) {
      if (existsSync(candidate.path)) return { path: candidate.path, source: candidate.source }
    }
    try {
      const { stdout } = await execFileAsync('exiftool', ['-ver'], {
        timeout: 4000,
        windowsHide: true
      })
      if (/\d/.test(stdout)) return { path: 'exiftool', source: 'path' }
    } catch {
      /* 未安装 ExifTool 时静默回退 Sharp */
    }
    return { path: null, source: null }
  })()

  try {
    exiftoolCache = await exiftoolDetectPromise
  } finally {
    exiftoolDetectPromise = null
  }
  return exiftoolCache
}

export async function detectExifTool(force = false): Promise<string | null> {
  return (await detectExifToolInfo(force)).path
}

/**
 * 仅当图片没有旋转方向（1 或未记录）时才适合用 ExifTool 直接 `-all=` 无损剥离；
 * 方向非 1 时直接删 EXIF 会导致展示方向改变，必须走 Sharp rotate() 重编码烘焙方向。
 */
export function shouldUseExifToolLossless(orientation: number | undefined): boolean {
  return orientation === undefined || orientation === 1
}

function toolErrorSummary(error: unknown): string {
  const err = error as { stderr?: string; message?: string }
  const stderr = typeof err.stderr === 'string' ? err.stderr : ''
  const tail = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-2)
    .join(' ')
  return tail.slice(0, 240) || err.message || '执行失败'
}

async function runExifTool(
  exiftoolPath: string,
  args: string[],
  signal?: AbortSignal
): Promise<void> {
  throwIfAborted(signal)
  try {
    await execFileAsync(exiftoolPath, args, {
      timeout: EXIFTOOL_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      signal
    })
  } catch (error) {
    if (signal?.aborted || isMediaToolCancelled(error)) throw new MediaToolCancelledError()
    throw new Error(`ExifTool 处理失败：${toolErrorSummary(error)}`)
  }
}

/** 图片压缩：保持原格式或转 WebP/AVIF/JPG，可限制最长边；输出不含元数据 */
export async function compressImage(
  inputPath: string,
  outputPath: string,
  opts: ImageCompressOptions,
  signal?: AbortSignal
): Promise<ImageResult> {
  return withImageDecode(async () => {
    throwIfAborted(signal)
    const targetFormat: SharpOutputFormat | null =
      opts.format === 'keep'
        ? sharpFormatOfExt(inputPath)
        : opts.format === 'jpg'
          ? 'jpeg'
          : opts.format
    if (!targetFormat) throw new Error('该图片格式不支持压缩（支持 JPG/PNG/WebP/AVIF）')
    let pipeline = sharp(inputPath).rotate()
    const maxEdge = opts.maxEdge && opts.maxEdge > 0 ? Math.round(opts.maxEdge) : null
    if (maxEdge) {
      pipeline = pipeline.resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true
      })
    }
    pipeline = encodeImage(pipeline, targetFormat, opts.quality)
    const { width, height } = await writeImage(pipeline, outputPath, signal)
    return { width, height, bytes: imageBytes(outputPath) }
  })
}

/** 图片尺寸调整：按最长边或百分比缩放，保持原格式；默认不放大 */
export async function resizeImage(
  inputPath: string,
  outputPath: string,
  opts: ImageResizeOptions,
  signal?: AbortSignal
): Promise<ImageResult> {
  return withImageDecode(async () => {
    throwIfAborted(signal)
    const targetFormat = sharpFormatOfExt(inputPath)
    if (!targetFormat) throw new Error('该图片格式不支持调整尺寸（支持 JPG/PNG/WebP/AVIF/TIFF）')
    let pipeline = sharp(inputPath).rotate()
    if (opts.mode === 'max-edge') {
      const edge = Math.round(clamp(opts.value, 16, 20000))
      pipeline = pipeline.resize({
        width: edge,
        height: edge,
        fit: 'inside',
        withoutEnlargement: !opts.allowUpscale
      })
    } else {
      const percent = clamp(opts.value, 1, 500)
      const meta = await sharp(inputPath).metadata()
      throwIfAborted(signal)
      const swapped = (meta.orientation ?? 1) >= 5 && (meta.orientation ?? 1) <= 8
      const displayWidth = swapped ? meta.height : meta.width
      if (!displayWidth) throw new Error('无法读取图片尺寸')
      pipeline = pipeline.resize({
        width: Math.max(1, Math.round((displayWidth * percent) / 100)),
        withoutEnlargement: false
      })
    }
    const defaultQuality = targetFormat === 'avif' ? 60 : 92
    pipeline = encodeImage(pipeline, targetFormat, defaultQuality)
    const { width, height } = await writeImage(pipeline, outputPath, signal)
    return { width, height, bytes: imageBytes(outputPath) }
  })
}

/**
 * 隐私清理（图片）：
 * - 探测到 ExifTool 且图片方向正常：复制文件后 `exiftool -all= -overwrite_original` 无损剥离；
 * - 未安装 / 方向非 1 / ExifTool 执行失败：回退 Sharp 重编码（先 rotate() 烘焙方向，质量 95）。
 */
export async function cleanImageMetadata(
  inputPath: string,
  outputPath: string,
  signal?: AbortSignal
): Promise<ImageCleanResult> {
  return withImageDecode(async () => {
    throwIfAborted(signal)
    const targetFormat = sharpFormatOfExt(inputPath)
    if (!targetFormat) throw new Error('该图片格式不支持元数据清理')
    const meta = await sharp(inputPath).metadata()
    throwIfAborted(signal)

    const exiftoolPath = await detectExifTool()
    throwIfAborted(signal)
    if (exiftoolPath && shouldUseExifToolLossless(meta.orientation)) {
      try {
        await copyFile(inputPath, outputPath)
        await runExifTool(exiftoolPath, ['-all=', '-overwrite_original', outputPath], signal)
        throwIfAborted(signal)
        const width = meta.autoOrient?.width ?? meta.width ?? 0
        const height = meta.autoOrient?.height ?? meta.height ?? 0
        return { width, height, bytes: imageBytes(outputPath), mode: 'exiftool' }
      } catch (error) {
        if (signal?.aborted || isMediaToolCancelled(error)) {
          await safeRemove(outputPath)
          throw new MediaToolCancelledError()
        }
        // ExifTool 失败或参数不兼容：清理半成品，回退 Sharp 重编码保证仍可清理成功
        await safeRemove(outputPath)
      }
    }

    const quality = targetFormat === 'avif' ? 75 : targetFormat === 'tiff' ? 100 : 95
    const pipeline = encodeImage(sharp(inputPath).rotate(), targetFormat, quality)
    const { width, height } = await writeImage(pipeline, outputPath, signal)
    return { width, height, bytes: imageBytes(outputPath), mode: 'sharp' }
  })
}

// ── FFmpeg 参数构造与执行 ──

function ffmpegErrorSummary(error: unknown): string {
  return toolErrorSummary(error)
}

async function runFfmpeg(args: string[], signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  try {
    await execFileAsync(getFfmpegPath(), args, {
      timeout: FFMPEG_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      signal
    })
  } catch (error) {
    if (signal?.aborted || isMediaToolCancelled(error)) throw new MediaToolCancelledError()
    throw new Error(`FFmpeg 处理失败：${ffmpegErrorSummary(error)}`)
  }
}

function ffmpegBase(inputPath: string): string[] {
  return ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath, '-map_metadata', '-1']
}

export function buildMetadataStripArgs(inputPath: string, outputPath: string): string[] {
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    inputPath,
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-c',
    'copy',
    outputPath
  ]
}

export function buildVideoCompressArgs(
  inputPath: string,
  outputPath: string,
  opts: VideoCompressOptions
): string[] {
  const crf = Math.round(clamp(opts.crf, 12, 40))
  const args = [...ffmpegBase(inputPath)]
  const maxHeight = opts.maxHeight && opts.maxHeight > 0 ? Math.round(opts.maxHeight) : null
  if (maxHeight) args.push('-vf', `scale=-2:'min(${maxHeight},ih)'`)
  if (opts.codec === 'vp9') {
    args.push(
      '-c:v',
      'libvpx-vp9',
      '-crf',
      String(crf),
      '-b:v',
      '0',
      '-row-mt',
      '1',
      '-deadline',
      'good',
      '-cpu-used',
      '2',
      '-c:a',
      'libopus',
      '-b:a',
      '128k'
    )
  } else if (opts.codec === 'hevc') {
    args.push(
      '-c:v',
      'libx265',
      '-preset',
      'medium',
      '-crf',
      String(crf),
      '-tag:v',
      'hvc1',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart'
    )
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      String(crf),
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart'
    )
  }
  args.push(outputPath)
  return args
}

export function buildAudioTranscodeArgs(
  inputPath: string,
  outputPath: string,
  opts: AudioTranscodeOptions
): string[] {
  const bitrate = Math.round(clamp(opts.bitrateKbps ?? 192, 32, 512))
  const args = [...ffmpegBase(inputPath), '-vn']
  switch (opts.format) {
    case 'mp3':
      args.push('-c:a', 'libmp3lame', '-b:a', `${bitrate}k`)
      break
    case 'm4a':
      args.push('-c:a', 'aac', '-b:a', `${bitrate}k`, '-movflags', '+faststart')
      break
    case 'ogg':
      args.push('-c:a', 'libopus', '-b:a', `${bitrate}k`)
      break
    case 'flac':
      args.push('-c:a', 'flac')
      break
    case 'wav':
      args.push('-c:a', 'pcm_s16le')
      break
  }
  args.push(outputPath)
  return args
}

export function buildFrameExtractArgs(
  inputPath: string,
  outputPath: string,
  opts: FrameExtractOptions
): string[] {
  const seconds = Math.max(0, Number.isFinite(opts.timeSeconds) ? opts.timeSeconds : 0)
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    String(seconds),
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-map_metadata',
    '-1',
    '-q:v',
    '2',
    outputPath
  ]
}

export function buildVideoToGifArgs(
  inputPath: string,
  outputPath: string,
  opts: VideoGifOptions
): string[] {
  const fps = Math.round(clamp(opts.fps, 1, 30))
  const width = Math.round(clamp(opts.width, 120, 1280))
  const duration = clamp(opts.durationSeconds, 0.2, 60)
  const start = Math.max(0, opts.startSeconds ?? 0)
  const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer`
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    String(start),
    '-i',
    inputPath,
    '-t',
    String(duration),
    '-an',
    '-vf',
    filter,
    '-map_metadata',
    '-1',
    '-loop',
    '0',
    outputPath
  ]
}

/** 隐私清理（音视频）：流拷贝，重封装时丢弃容器元数据与章节，不重编码 */
export async function stripMediaMetadata(
  inputPath: string,
  outputPath: string,
  signal?: AbortSignal
): Promise<MediaFileResult> {
  await runFfmpeg(buildMetadataStripArgs(inputPath, outputPath), signal)
  return { bytes: imageBytes(outputPath) }
}

export async function compressVideo(
  inputPath: string,
  outputPath: string,
  opts: VideoCompressOptions,
  signal?: AbortSignal
): Promise<MediaFileResult> {
  await runFfmpeg(buildVideoCompressArgs(inputPath, outputPath, opts), signal)
  return { bytes: imageBytes(outputPath) }
}

export async function transcodeAudio(
  inputPath: string,
  outputPath: string,
  opts: AudioTranscodeOptions,
  signal?: AbortSignal
): Promise<MediaFileResult> {
  await runFfmpeg(buildAudioTranscodeArgs(inputPath, outputPath, opts), signal)
  return { bytes: imageBytes(outputPath) }
}

export async function extractAudioFromVideo(
  inputPath: string,
  outputPath: string,
  opts: AudioTranscodeOptions,
  signal?: AbortSignal
): Promise<MediaFileResult> {
  return transcodeAudio(inputPath, outputPath, opts, signal)
}

export async function extractVideoFrame(
  inputPath: string,
  outputPath: string,
  opts: FrameExtractOptions,
  signal?: AbortSignal
): Promise<ImageResult> {
  await runFfmpeg(buildFrameExtractArgs(inputPath, outputPath, opts), signal)
  throwIfAborted(signal)
  const meta = await sharp(outputPath).metadata()
  return {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    bytes: imageBytes(outputPath)
  }
}

export async function convertVideoToGif(
  inputPath: string,
  outputPath: string,
  opts: VideoGifOptions,
  signal?: AbortSignal
): Promise<MediaFileResult> {
  await runFfmpeg(buildVideoToGifArgs(inputPath, outputPath, opts), signal)
  return { bytes: imageBytes(outputPath) }
}
