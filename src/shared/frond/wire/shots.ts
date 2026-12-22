export type ShotOcrStatus = 'pending' | 'done' | 'failed'

export interface ShotIndexEntry {
  filePath: string
  fileName: string
  fileSize: number
  mtime: number
  capturedAt: number
  ocrStatus: ShotOcrStatus
  ocrText: string | null
}

export interface ShotIndexSummary {
  /** 本次扫描新发现/更新的截图数 */
  indexed: number
  total: number
  pending: number
  done: number
  failed: number
  dirs: string[]
}

export interface ShotCopyResult {
  ok: boolean
  error?: string
  fileName?: string
}
