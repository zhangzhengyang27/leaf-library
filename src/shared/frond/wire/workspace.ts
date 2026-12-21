export type ClipboardEntryKind = 'text' | 'image'
export type ClipboardOcrStatus = 'pending' | 'done' | 'failed'

export interface ClipboardEntry {
  id: string
  /** 条目类型：文本（含富文本 flavor）或图片（PNG，落盘在 clipboard-history/images） */
  kind: ClipboardEntryKind
  text: string
  createdAt: number
  charCount: number
  pinned: boolean
  /** Paste-as：复制自网页 / Office 的富文本 flavor（加密落盘，回写剪贴板时原样带上） */
  html?: string
  rtf?: string
  /** 图片条目元数据；filePath 仅主进程与受信渲染层可见 */
  filePath?: string
  width?: number
  height?: number
  /** 图片条目的离线 OCR 结果与状态 */
  ocrText?: string
  ocrStatus?: ClipboardOcrStatus
}

export interface ClipboardStats {
  total: number
  pinned: number
  bytes: number
  images?: number
  ocrDone?: number
}

export interface ClipboardDecodeResult {
  ok: boolean
  text?: string
  error?: string
}

export interface ClipboardPasteResult {
  ok: boolean
  error?: string
}

export interface ClipboardThumbnailResult {
  ok: boolean
  dataUrl?: string
  error?: string
}

export interface FileIndexItem {
  path: string
  name: string
  dir: string
  ext: string
  size: number
  mtimeMs: number
}

export interface FileIndexHit extends FileIndexItem {
  score: number
}

export interface FileIndexStatus {
  roots: string[]
  indexedCount: number
  updatedAt: number
  indexing: boolean
}
