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
  /** 产物在磁盘上的绝对路径，供「打开所在文件夹」使用 */
  outputPath: string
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
  cancelled?: boolean
  error?: string
}

export type MediaToolKind =
  | 'image-compress'
  | 'image-resize'
  | 'privacy-clean'
  | 'video-compress'
  | 'audio-convert'
  | 'extract-audio'
  | 'extract-frame'
  | 'video-to-gif'

export const MEDIA_TOOL_LABELS: Record<MediaToolKind, string> = {
  'image-compress': '图片压缩',
  'image-resize': '图片尺寸调整',
  'privacy-clean': '隐私与元数据清理',
  'video-compress': '视频压缩',
  'audio-convert': '音频转码',
  'extract-audio': '视频提取音频',
  'extract-frame': '视频截帧',
  'video-to-gif': '视频转 GIF'
}

export type MediaToolRequest =
  | { tool: 'image-compress'; ids: string[]; options: ImageCompressOptions }
  | { tool: 'image-resize'; ids: string[]; options: ImageResizeOptions }
  | { tool: 'privacy-clean'; ids: string[] }
  | { tool: 'video-compress'; ids: string[]; options: VideoCompressOptions }
  | { tool: 'audio-convert'; ids: string[]; options: AudioTranscodeOptions }
  | { tool: 'extract-audio'; ids: string[]; options: AudioTranscodeOptions }
  | { tool: 'extract-frame'; ids: string[]; options: FrameExtractOptions }
  | { tool: 'video-to-gif'; ids: string[]; options: VideoGifOptions }

export type ImageCompressPresetId = 'web' | 'wechat' | 'archive' | 'xiaohongshu' | 'avatar'

export interface ImageCompressPreset {
  id: ImageCompressPresetId
  label: string
  summary: string
  options: ImageCompressOptions
}

/** 图片压缩常用预设（网页分享 / 微信尺寸 / 归档保真 / 小红书尺寸 / 头像尺寸） */
export const IMAGE_COMPRESS_PRESETS: readonly ImageCompressPreset[] = [
  {
    id: 'web',
    label: '网页分享',
    summary: 'WebP · 质量 80 · 最长边 2560',
    options: { format: 'webp', quality: 80, maxEdge: 2560 }
  },
  {
    id: 'wechat',
    label: '微信尺寸',
    summary: 'JPG · 质量 82 · 最长边 1080',
    options: { format: 'jpg', quality: 82, maxEdge: 1080 }
  },
  {
    id: 'xiaohongshu',
    label: '小红书尺寸',
    summary: 'JPG · 质量 85 · 最长边 1440',
    options: { format: 'jpg', quality: 85, maxEdge: 1440 }
  },
  {
    id: 'avatar',
    label: '头像尺寸',
    summary: 'JPG · 质量 88 · 最长边 512',
    options: { format: 'jpg', quality: 88, maxEdge: 512 }
  },
  {
    id: 'archive',
    label: '归档保真',
    summary: '保持原格式 · 质量 92 · 原尺寸',
    options: { format: 'keep', quality: 92 }
  }
]

export type VideoCompressPresetId = 'web' | 'wechat' | 'archive' | 'xiaohongshu' | 'douyin'

export interface VideoCompressPreset {
  id: VideoCompressPresetId
  label: string
  summary: string
  options: VideoCompressOptions
}

/** 视频压缩常用预设：网页/小红书/抖音等社交平台规格、微信尺寸与原分辨率归档 */
export const VIDEO_COMPRESS_PRESETS: readonly VideoCompressPreset[] = [
  {
    id: 'web',
    label: '网页分享',
    summary: 'H.264 · CRF 23 · 最高 1080p',
    options: { codec: 'h264', crf: 23, maxHeight: 1080 }
  },
  {
    id: 'wechat',
    label: '微信尺寸',
    summary: 'H.264 · CRF 28 · 最高 720p',
    options: { codec: 'h264', crf: 28, maxHeight: 720 }
  },
  {
    id: 'xiaohongshu',
    label: '小红书视频',
    summary: 'H.264 · CRF 25 · 最高 1080p',
    options: { codec: 'h264', crf: 25, maxHeight: 1080 }
  },
  {
    id: 'douyin',
    label: '抖音/短视频',
    summary: 'H.264 · CRF 26 · 最高 1080p',
    options: { codec: 'h264', crf: 26, maxHeight: 1080 }
  },
  {
    id: 'archive',
    label: '归档保真',
    summary: 'H.264 · CRF 20 · 原分辨率',
    options: { codec: 'h264', crf: 20, maxHeight: null }
  }
]

export type MediaJobState = 'queued' | 'running' | 'done' | 'cancelled' | 'failed'

export interface MediaJobProgress {
  jobId: string
  tool: MediaToolKind
  /** 发起任务的原始请求（供任务中心按原参数重试） */
  request: MediaToolRequest
  state: MediaJobState
  /** 本批去重后的素材总数 */
  total: number
  /** 已处理完成（含失败与跳过）的数量 */
  completed: number
  processed: number
  failed: number
  skipped: number
  currentFile?: string
  cancelling?: boolean
  error?: string
  result?: MediaToolBatchResult
  createdAt: number
  startedAt?: number
  finishedAt?: number
}

export interface MediaJobHandle {
  jobId: string
  total: number
}

export type ExifToolSource = 'settings' | 'env' | 'resources' | 'path' | null

export interface MediaToolsCapabilities {
  /** 是否探测到 ExifTool（用于图片元数据无损清理；未安装时回退 Sharp 重编码） */
  exiftoolAvailable: boolean
  /** 实际生效的 ExifTool 路径（可执行文件路径或 PATH 中的命令名），未检测到为 null */
  exiftoolPath: string | null
  /** 生效来源：设置指定 / 环境变量 / 资源目录 / 系统 PATH */
  exiftoolSource: ExifToolSource
  /** 用户在设置中指定的路径（空字符串表示自动探测） */
  configuredExiftoolPath: string
}

export function exiftoolSourceLabel(source: ExifToolSource): string {
  switch (source) {
    case 'settings':
      return '设置指定'
    case 'env':
      return '环境变量 LEAF_EXIFTOOL_PATH'
    case 'resources':
      return '应用资源目录'
    case 'path':
      return '系统 PATH'
    default:
      return '未检测到'
  }
}

export function isTerminalMediaJobState(state: MediaJobState): boolean {
  return state === 'done' || state === 'cancelled' || state === 'failed'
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
