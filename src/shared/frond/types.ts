/** Leaf × Frond 共享的少量应用级类型（跨 preload / renderer / main） */

export interface FrondImportTableReport {
  sourceTable: string
  targetTable: string
  total: number
  imported: number
  skipped: number
}

export type FrondImportConflictPolicy = 'skip' | 'overwrite'

export interface FrondImportProgress {
  phase: 'backup' | 'preferences' | 'tables' | 'clipboard' | 'plugins' | 'done'
  message: string
  /** 当前阶段进度（从 0 开始） */
  current?: number
  total?: number
}

export interface FrondImportOptions {
  sourcePath?: string
  /** 只统计不写库（不创建备份，不迁移文件） */
  dryRun?: boolean
  /** 目标已有数据时的策略：skip=整表跳过/偏好只补缺；overwrite=覆盖同名记录/偏好以旧库为准 */
  conflictPolicy?: FrondImportConflictPolicy
  onProgress?: (progress: FrondImportProgress) => void
}

export interface FrondImportReport {
  ok: boolean
  sourcePath: string
  backupPath?: string
  skippedReason?: string
  conflictPolicy?: FrondImportConflictPolicy
  tables: FrondImportTableReport[]
  preferences: number
  totalRows: number
  /** 从旧 Frond 剪贴板历史迁移的文本条数 */
  clipboardEntries?: number
  /** 迁移的启动器插件数量（试运行时为可迁移数量） */
  plugins?: number
  /** 因已安装/内置/冲突策略跳过的启动器插件数量 */
  pluginsSkipped?: number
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
