/** Leaf × Frond 共享的少量应用级类型（跨 preload / renderer / main） */

export interface FrondImportTableReport {
  sourceTable: string
  targetTable: string
  total: number
  imported: number
  skipped: number
}

export interface FrondImportReport {
  ok: boolean
  sourcePath: string
  backupPath?: string
  skippedReason?: string
  tables: FrondImportTableReport[]
  preferences: number
  totalRows: number
  /** 从旧 Frond 剪贴板历史迁移的文本条数 */
  clipboardEntries?: number
  warnings?: string[]
  durationMs: number
}

export interface FrondLauncherConfig {
  hotkey: string
  showInTray: boolean
  hideOnBlur: boolean
  confirmBeforeQuit: boolean
}

export interface FrondAppInfo {
  appDbPath: string
  libraryDbPath: string
  platform: NodeJS.Platform
  versions: {
    electron: string
    chrome: string
    node: string
  }
}
