/**
 * PhotoRepository 的数据类型、数据库行形状与基础 SELECT。
 * 从 PhotoRepository.ts 拆出。
 */
import type { AssetKind } from '@shared/assetTypes'
import type { SearchHit } from '@shared/searchTypes'
import type { AnalysisStatusMap } from '@shared/analysis'

/** addPhoto / addPhotos 的元数据形状（导入层可透传 Eagle 等来源的字段） */
export interface PhotoAddMetadata {
  width?: number
  height?: number
  fileSize?: number
  createdAt?: number
  modifiedAt?: number
  source?: string
  kind?: AssetKind
  sourceUrl?: string
  description?: string
  sourcePath?: string
  /** copy 模式：原文件的出生时间（副本的 birthtime 是导入那一刻，不能用） */
  fsCreatedAt?: number
}

export interface Photo {
  id: string
  filePath: string
  fileName: string
  fileSize: number
  width?: number
  height?: number
  createdAt: number // 拍摄时间（无 EXIF 时为文件修改时间）
  takenAt?: number // EXIF 拍摄时间
  importedAt: number // 导入时间
  modifiedAt: number // 文件修改时间
  tags: string[]
  isFavorite: boolean
  dateSection: string // YYYY-MM-DD
  // —— 014 起新增（处理管线/素材库）——
  kind: AssetKind // image | video | audio | font | file | bookmark（016/017）
  durationMs?: number // 视频/音频时长
  /** 视频实测帧率（022，ffmpeg 探测；逐帧步进按它挪时间） */
  fps?: number
  /** 音频 BPM（024，仅在确实测出正数时挂上，检查器据此决定显不显示） */
  bpm?: number
  folderId?: string // 所属文件夹
  sourceUrl?: string // 书签来源 URL（017，kind='bookmark'）
  rating: number // 0-5
  description?: string
  source: string // manual | screenshot | clipboard | ...
  thumbStatus: number // 0 待处理 / 1 完成 / 2 失败
  /** B-20：thumb_status=2 时的失败原因（迁移 029） */
  thumbError?: string | null
  phash?: string // 64 位感知哈希（二期以图搜图/查重）
  colorDominant?: string // 主色 #rrggbb
  palette?: string[] // 主色板（006，检查器色点行，Eagle 多色板形态）
  cameraModel?: string
  lensModel?: string
  iso?: number
  aperture?: number
  shutter?: string
  focalLength?: number
  latitude?: number
  longitude?: number
  hash?: string // 文件 md5（精确去重）
  lastViewedAt?: number // 最近查看时间（§3 L4 / §2.B 固定入口）
  fsCreatedAt?: number // 文件系统创建时间（003，排列「创建日期」）
  fsModifiedAt?: number // 文件系统修改时间（003，排列「修改日期」）
  pinnedAt?: number // 置顶时间（004，置顶项视图内优先）
  sourcePath?: string // F11：copy 模式导入时的原始路径
  missingAt?: number // F11：断链标记（扫描时置位，重定位/恢复后清除）
  ocrText?: string // F12：图片内文字（tesseract，搜索/检查器用）
  /** D-12：OCR 置信度 0–100；旧行/未记录为 undefined */
  ocrConfidence?: number
  docText?: string // 迁移 018：文档正文（officeparser，搜索/检查器用）
  /** E-10：分析流水线各阶段状态（迁移 030；JSON 列） */
  analysis?: AnalysisStatusMap
  /** D-07：仅搜索页内存态，不落库；卡片显示命中字段/片段 */
  searchHits?: SearchHit[]
}

/** 处理管线回填的数据（exifr / sharp / sharp-phash 产物） */
export interface PhotoProcessingResult {
  takenAt?: number | null
  width?: number
  height?: number
  durationMs?: number | null
  /** 视频实测帧率；undefined=本次没探（不覆盖旧值），null=探了但没有 */
  fps?: number | null
  /** 音频波形峰值（400 个 0–255，迁移 024）；同 fps 语义：undefined 不覆盖旧值 */
  waveform?: Uint8Array | Buffer | null
  /** 节拍估计（整数拍/分）；null=算不出节拍感 */
  bpm?: number | null
  hash?: string
  phash?: string
  colorDominant?: string
  palette?: string[]
  cameraModel?: string
  lensModel?: string
  iso?: number
  aperture?: number
  shutter?: string
  focalLength?: number
  latitude?: number
  longitude?: number
}

export interface PhotoRow {
  id: string
  source_url?: string | null
  file_path: string
  file_name: string
  file_size: number
  width: number | null
  height: number | null
  taken_at: number | null
  imported_at: number
  updated_at: number
  hash: string | null
  is_favorite: number
  rating: number
  description: string | null
  camera_model: string | null
  lens_model: string | null
  iso: number | null
  aperture: number | null
  shutter: string | null
  focal_length: number | null
  latitude: number | null
  longitude: number | null
  phash: string | null
  color_dominant: string | null
  palette?: string | null
  thumb_status: number
  /** B-20：thumb_status=2 时的失败原因（迁移 029） */
  thumb_error?: string | null
  source: string
  kind: string
  duration_ms: number | null
  fps?: number | null
  /** 024：音频 BPM（列表 SELECT 未取时为空，仅在有值的行上挂到 Photo.bpm） */
  bpm?: number | null
  folder_id: string | null
  deleted_at: number | null
  last_viewed_at: number | null
  fs_created_at: number | null
  fs_modified_at: number | null
  pinned_at: number | null
  source_path?: string | null
  missing_at?: number | null
  ocr_text?: string | null
  ocr_confidence?: number | null
  doc_text?: string | null
  analysis_status?: string | null
}

export const PHOTO_SELECT = `
  SELECT * FROM photo_photos
`

export interface PhotoPage {
  items: Photo[]
  /** null = 已到末页 */
  nextCursor: string | null
  /** 同 WHERE 的总数（与分页无关，供 UI 计数） */
  total: number
}
