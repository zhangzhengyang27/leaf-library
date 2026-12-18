/** 图片 / 音视频工具箱共享类型与纯函数（主进程、preload、渲染层共用） */

export type ImageCompressFormat = 'keep' | 'webp' | 'avif' | 'jpg'

export interface ImageCompressOptions {
  format: ImageCompressFormat
  /** 1–100；PNG 保持格式时仅做无损压缩，忽略该值 */
  quality: number
  /** 约束最长边（像素），不放大 */
  maxEdge?: number
}

export type ImageResizeMode = 'max-edge' | 'percent'

export interface ImageResizeOptions {
  mode: ImageResizeMode
  /** max-edge: 像素；percent: 1–500 */
  value: number
  /** 仅 max-edge 有意义；默认不放大 */
  allowUpscale?: boolean
}

export type VideoCompressCodec = 'h264' | 'hevc' | 'vp9'

export interface VideoCompressOptions {
  codec: VideoCompressCodec
  /** 18–32，越大体积越小 */
  crf: number
  /** 最大高度（像素），null/0 = 保持原尺寸 */
  maxHeight?: number | null
}

export type AudioFormat = 'mp3' | 'm4a' | 'flac' | 'wav' | 'ogg'

export interface AudioTranscodeOptions {
  format: AudioFormat
  /** 有损格式码率（kbps），默认 192 */
  bitrateKbps?: number
}

export interface FrameExtractOptions {
  /** 秒数；0 = 第一帧 */
  timeSeconds: number
  format: 'png' | 'jpg'
}

export interface VideoGifOptions {
  fps: number
  width: number
  startSeconds?: number
  durationSeconds: number
}

export interface MediaToolProcessedItem {
  sourceId: string
  fileName: string
  outputId: string
  outputName: string
  beforeBytes: number
  afterBytes: number
}

export interface MediaToolFailedItem {
  sourceId: string
  fileName: string
  reason: string
}

export interface MediaToolBatchResult {
  ok: boolean
  processed: MediaToolProcessedItem[]
  failed: MediaToolFailedItem[]
  skipped: number
  error?: string
}

export const COMPRESSIBLE_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const
export const CLEANABLE_IMAGE_EXTENSIONS = [...COMPRESSIBLE_IMAGE_EXTENSIONS, 'tif', 'tiff'] as const
export const TRANSCODE_AUDIO_FORMATS: AudioFormat[] = ['mp3', 'm4a', 'flac', 'wav', 'ogg']
export const EXTRACT_AUDIO_FORMATS: AudioFormat[] = ['mp3', 'm4a', 'wav']

export function extensionOfFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

export function isCompressibleImageFile(fileName: string): boolean {
  return (COMPRESSIBLE_IMAGE_EXTENSIONS as readonly string[]).includes(extensionOfFile(fileName))
}

export function isCleanableImageFile(fileName: string): boolean {
  return (CLEANABLE_IMAGE_EXTENSIONS as readonly string[]).includes(extensionOfFile(fileName))
}

/** 解析「秒」或「mm:ss」/「hh:mm:ss」为秒；非法输入返回 null */
export function parseMediaTimeToSeconds(input: string): number | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const value = Number(trimmed)
    return Number.isFinite(value) && value >= 0 ? value : null
  }
  const parts = trimmed.split(':')
  if (parts.length < 2 || parts.length > 3) return null
  if (!parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))) return null
  if (parts.length === 2 && parts.some((part) => !/^\d+$/.test(part))) return null
  if (parts.length === 3 && parts.slice(0, 2).some((part) => !/^\d+$/.test(part))) return null
  const nums = parts.map((part) => Number(part))
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null
  if (parts.slice(1).some((part) => Number(part) >= 60)) return null
  return nums.reduce((acc, n) => acc * 60 + n, 0)
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}
