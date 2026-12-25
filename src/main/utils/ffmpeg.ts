/**
 * F-08 · FFmpeg 定位与能力探测
 *
 * 优先级：`LEAF_FFMPEG_PATH` > 打包的 @ffmpeg-installer > 系统 `ffmpeg`。
 * 打包版固定在 4.4，足够覆盖 H.264/AAC/MP3/波形；但 AV1 解码、HDR 色调映射
 * 依赖构建选项与系统硬件，不能只看版本号，所以这里用 `-version` + `-encoders/-filters`
 * 实测一次并缓存，设置页展示“能不能做”，避免用户以为所有视频都能预览。
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

let cachedFfmpegPath: string | null = null
let cachedCapabilities: FfmpegCapabilities | null = null

export interface FfmpegCapabilities {
  path: string
  version: string | null
  /** 有 AV1 解码器（libdav1d / libaom / av1 软解） */
  av1Decode: boolean
  /** 有 AV1 编码器（libaom-av1 / libsvtav1 / av1_nvenc 等） */
  av1Encode: boolean
  /** 有 zscale + tonemap，能做 HDR→SDR 预览 */
  hdrTonemap: boolean
  error?: string
}

function candidatePaths(): string[] {
  const out: string[] = []
  const override = process.env.LEAF_FFMPEG_PATH?.trim()
  if (override) out.push(override)
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 无类型声明的 CommonJS 包
    const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg')
    const ffmpegPath: string | undefined = ffmpegInstaller.path
    if (ffmpegPath) {
      out.push(
        ffmpegPath.replace('app.asar', 'app.asar.unpacked'),
        ffmpegPath,
        ffmpegPath.replace(/.*node_modules/, join(process.cwd(), 'node_modules'))
      )
    }
  } catch {
    /* 没装打包版就走系统 */
  }
  out.push('ffmpeg')
  return out
}

export function getFfmpegPath(): string {
  if (cachedFfmpegPath !== null) return cachedFfmpegPath
  const override = process.env.LEAF_FFMPEG_PATH?.trim()
  if (override) {
    if (existsSync(override)) {
      cachedFfmpegPath = override
      return override
    }
    console.warn('LEAF_FFMPEG_PATH 指向的文件不存在，继续自动查找:', override)
  }
  for (const p of candidatePaths()) {
    if (p === 'ffmpeg' || existsSync(p)) {
      cachedFfmpegPath = p
      return p
    }
  }
  cachedFfmpegPath = 'ffmpeg'
  return cachedFfmpegPath
}

/** 纯解析：版本、AV1 解码/编码、HDR 滤镜。拆出来便于用真实 `-version/-encoders` 文本做单测 */
export function parseFfmpegCapabilities(
  path: string,
  versionText: string,
  encodersText: string,
  decodersText: string,
  filtersText: string
): FfmpegCapabilities {
  const version = /ffmpeg version (\S+)/i.exec(versionText)?.[1] ?? null
  const av1Decode = /libdav1d|\bav1\b/i.test(decodersText)
  const av1Encode = /libaom-av1|libsvtav1|av1_nvenc|av1_qsv|av1_amf|av1_vaapi/i.test(encodersText)
  const hdrTonemap = /\bzscale\b/i.test(filtersText) && /\btonemap\b/i.test(filtersText)
  return { path, version, av1Decode, av1Encode, hdrTonemap }
}

export async function detectFfmpegCapabilities(force = false): Promise<FfmpegCapabilities> {
  if (cachedCapabilities && !force) return cachedCapabilities
  const bin = getFfmpegPath()
  try {
    const [ver, enc, dec, filt] = await Promise.all([
      execFileAsync(bin, ['-hide_banner', '-version'], { timeout: 8000, windowsHide: true }),
      execFileAsync(bin, ['-hide_banner', '-encoders'], {
        timeout: 8000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024
      }),
      execFileAsync(bin, ['-hide_banner', '-decoders'], {
        timeout: 8000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024
      }),
      execFileAsync(bin, ['-hide_banner', '-filters'], {
        timeout: 8000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024
      })
    ])
    cachedCapabilities = parseFfmpegCapabilities(
      bin,
      ver.stdout,
      enc.stdout,
      dec.stdout,
      filt.stdout
    )
  } catch (error) {
    cachedCapabilities = {
      path: bin,
      version: null,
      av1Decode: false,
      av1Encode: false,
      hdrTonemap: false,
      error: (error as Error).message
    }
  }
  return cachedCapabilities
}

/** 单测用：清掉进程级缓存，避免环境变量用例互相污染 */
export function resetFfmpegCacheForTests(): void {
  cachedFfmpegPath = null
  cachedCapabilities = null
}
