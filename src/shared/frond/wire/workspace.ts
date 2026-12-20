export interface ClipboardEntry {
  id: string
  text: string
  createdAt: number
  charCount: number
  pinned: boolean
}

export interface ClipboardStats {
  total: number
  pinned: number
  bytes: number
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