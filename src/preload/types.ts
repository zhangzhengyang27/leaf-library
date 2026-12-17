import type { PhotoAnnotation } from '@shared/annotations'

export type DescriptionPolicy = 'empty-only' | 'overwrite' | 'append' | 'keep'

/** E-02：文本任务 provider registry */
export type AiTextProviderId = 'deepseek' | 'openai' | 'ollama' | 'lmstudio'

/** G-02：快捷键保存/导入结果 */
export interface ShortcutValidationResult {
  ok: boolean
  values: Record<string, string>
  conflicts: Array<{ key: string; ids: string[] }>
  error?: string
}

/** D-15：视频镜头 */
export interface VideoShot {
  idx: number
  startMs: number
  endMs: number
  thumbDataUrl?: string
}

/** D-14：音频转写结果（cues 用于时间码跳转，text 已写入 ocr_text 供搜索） */
export interface TranscriptResult {
  cues: Array<{ startMs: number; endMs: number; text: string }>
  text: string
  createdAt: number
}

/** C-02：批量收藏单条结果 */
export interface BookmarkBatchItem {
  url: string
  ok: boolean
  photoId?: string
  error?: string
}

export interface AiTextProviderConfig {
  provider: AiTextProviderId
  label: string
  kind: 'cloud' | 'local'
  endpoint: string
  model: string
  requiresKey: boolean
  keyConfigured: boolean
  keyHint: string
  pricing: { inputPerMillion: number; outputPerMillion: number }
  fallback: boolean
  localEndpoint: string
  localModel: string
}

export interface AiTextProviderRegistryItem extends AiTextProviderConfig {
  defaultEndpoint: string
  defaultModel: string
}

/** I-10：MCP scoped token（不含明文/哈希） */
export type McpScopeName = 'read' | 'write' | 'import' | 'organize'

export interface ScopedTokenSummary {
  id: string
  name: string
  scopes: McpScopeName[]
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
  revokedAt: number | null
  expired: boolean
}

export interface Tag {
  id: string
  name: string
  color?: string | null
  /** 六期标签分组：父标签 id（null=顶层） */
  parentId?: string | null
  /** 028：群组描述（Eagle group-description） */
  description?: string | null
  /** 028：常用标签（Eagle starred，用户手动设定） */
  starred?: boolean
  /** 028：群组展示顺序 */
  sortOrder?: number
  /** 028：群组标记（Eagle 群组=容器） */
  isGroup?: boolean
  usageCount?: number
  createdAt: number
}

/** 写入类通道统一回全量列表（省掉"写完再拉一次"的竞态） */
export interface AnnotationWriteResult {
  ok: boolean
  id?: string
  error?: string
  items?: PhotoAnnotation[]
}

export interface EditorSettings {
  fontSize: number
  fontFamily: string
  wrap: boolean
  tabSize: number
  matchBrackets: boolean
  highlightLine: boolean
  // Prettier 格式化设置
  semi: boolean
  singleQuote: boolean
  trailingComma: 'none' | 'es5' | 'all'
}

export interface Preferences {
  editor: EditorSettings
  theme: 'light' | 'dark' | 'auto'
}

export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultLanguage: string
  isOpen: boolean
  orderIndex: number
  createdAt: number
  updatedAt: number
}

export interface PhotoPage {
  items: Photo[]
  /** null = 已到末页 */
  nextCursor: string | null
  /** 同 WHERE 的总数（与分页无关，供 UI 计数） */
  total: number
}

export interface Photo {
  id: string
  filePath: string
  fileName: string
  fileSize: number
  width?: number
  height?: number
  createdAt: number
  takenAt?: number
  importedAt: number
  modifiedAt: number
  tags: string[]
  isFavorite: boolean
  dateSection: string
  rating: number
  description?: string
  source: string
  thumbStatus: number
  /** B-20：缩略图/解码失败原因 */
  thumbError?: string | null
  kind: 'image' | 'video' | 'audio' | 'font' | 'text' | 'file' | 'bookmark'
  durationMs?: number
  /** 视频实测帧率（迁移 022，逐帧步进按它挪时间） */
  fps?: number
  /** 节拍估计（迁移 024，ffmpegAudio.estimateBpm 算的整数拍/分；无节拍感为 undefined） */
  bpm?: number
  folderId?: string
  /** 来源链接（六期书签；六轮起检查器可编辑任意素材的链接；null=清除） */
  sourceUrl?: string | null
  phash?: string
  colorDominant?: string
  cameraModel?: string
  lensModel?: string
  iso?: number
  aperture?: number
  shutter?: string
  focalLength?: number
  latitude?: number
  longitude?: number
  hash?: string
  lastViewedAt?: number
  /** 文件系统创建时间（003，排列「创建日期」） */
  fsCreatedAt?: number
  /** 文件系统修改时间（003，排列「修改日期」） */
  fsModifiedAt?: number
  /** 置顶时间（004，置顶项视图内优先） */
  pinnedAt?: number
  /** F11：copy 模式导入时的原始路径 */
  sourcePath?: string
  /** F11：断链标记（原文件丢失） */
  missingAt?: number
}

export interface SmartAlbumRules {
  tags?: string[]
  kinds?: string[]
  favorite?: boolean
  minRating?: number
  formats?: string[]
  minWidth?: number
  minHeight?: number
  colorHue?: string
  minFileSize?: number
  maxFileSize?: number
  minDurationMs?: number
  maxDurationMs?: number
  sourceUrl?: string
  descriptionKeyword?: string
  takenFrom?: number
  takenTo?: number
  importedFrom?: number
  importedTo?: number
  keyword?: string
}

export interface SmartAlbum {
  id: string
  name: string
  rules: SmartAlbumRules
  /** M4（026）：父智能夹 id；null = 根级 */
  parentId: string | null
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface PhotoFolder {
  id: string
  name: string
  parentId: string | null
  photoCount: number
  createdAt: number
  updatedAt: number
  /** 二十四轮：emoji 图标（undefined=默认图形） */
  icon?: string
  /** 十二轮：视图覆盖（m005；undefined=跟随全局） */
  viewLayout?: string
  viewSort?: string
  viewDisplay?: string
}

export interface SystemInfo {
  userDataPath: string
  dbPath: string
  migrationDone: boolean
}

export type TelemetryMode = 'off' | 'local' | 'remote'
