/**
 * C-14/C-15：导入策略与逐文件结果清单（主进程 / preload / 渲染层共用）
 */
export type ImportDuplicatePolicy = 'skip' | 'replace' | 'keepBoth' | 'metadataOnly'

export interface ImportFailure {
  path: string
  reason: string
}

export interface ImportReport<TPhoto> {
  /** 本次新增（含 replace 换绑后的行）的素材 */
  photos: TPhoto[]
  /** 逐文件失败原因（不可达/敏感文件/拷贝失败/扫描超限等） */
  failures: ImportFailure[]
  /** 已在库中而跳过的数量 */
  skipped: number
  /** 已替换同源素材的数量 */
  replaced: number
  /** 仅更新元数据的数量 */
  metadataOnly: number
  truncated: boolean
  /** 扫描阶段读取失败/超限的路径（最多 500 条） */
  failedPaths: ImportFailure[]
  failedDirs: number
  fileCount: number
}
