import type {
  ShortcutValidationResult,
  Tag,
  EditorSettings,
  Preferences,
  SystemInfo,
  TelemetryMode
} from '../types'
import type { UpdateEvent } from '../../renderer/src/types/update'
import type { UpdateStatus } from '../../renderer/src/types/update'
import type { LogPreview } from '@shared/types'
import type { ShortcutDef } from '@shared/shortcut'

export interface LibraryAPI {
  libraries: {
    list: () => Promise<{
      activeId: string
      libraries: Array<{
        id: string
        name: string
        path: string
        legacy: boolean
        active: boolean
        createdAt: number
        lastOpenedAt: number
      }>
    }>
    create: (name: string) => Promise<{ id: string; name: string; path: string }>
    rename: (id: string, name: string) => Promise<boolean>
    unregister: (id: string) => Promise<boolean>
    switchTo: (id: string) => Promise<void>
    mergePreview: (sourceId: string) => Promise<{
      photosTotal: number
      photosToAdd: number
      photosSkipped: number
      tagsTotal: number
      tagsToAdd: number
    }>
    mergeFrom: (sourceId: string) => Promise<{
      photosAdded: number
      photosSkipped: number
      tagsAdded: number
      cancelled?: boolean
      error?: string
    }>
    cancelMerge: () => Promise<boolean>
    onMergeProgress: (
      cb: (payload: {
        phase: 'tags' | 'photos' | 'done'
        current: number
        total: number
        photosAdded: number
        photosSkipped: number
        tagsAdded: number
        cancelled?: boolean
        error?: string
      }) => void
    ) => () => void
    moveTo: (
      targetLibraryId: string,
      photoIds: string[]
    ) => Promise<{
      moved: number
      skipped: number
    }>
    /** K-09：迁移向导——选择 U 盘/移动硬盘目标目录 */
    pickMigrationTarget: () => Promise<string | null>
    /** K-09：把当前库完整迁移到目标目录并注册为新库（不自动切换） */
    migrateTo: (
      parentDir: string,
      name: string
    ) => Promise<{
      ok: boolean
      entry?: { id: string; name: string; path: string }
      path?: string
      files: number
      bytes: number
      error?: string
    }>
    onMigrationProgress: (
      cb: (p: {
        phase: 'scan' | 'copy' | 'verify' | 'done'
        current: number
        total: number
        bytes: number
        totalBytes: number
        file?: string
      }) => void
    ) => () => void
  }
  /** A-05/A-06 库体检与存储分析 */
  libraryHealth: {
    getReport: () => Promise<{
      generatedAt: number
      libraryName: string
      root: string
      totals: {
        photos: number
        bytes: number
        trashPhotos: number
        trashBytes: number
        dbBytes: number
        backupBytes: number
      }
      issues: Array<{
        key:
          | 'missing'
          | 'thumbFailed'
          | 'thumbPending'
          | 'duplicates'
          | 'vectorPending'
          | 'orphanThumbs'
          | 'analysisFailed'
        label: string
        count: number
        hint: string
        action?: 'rescanMissing' | 'openDuplicates' | 'pruneOrphans'
        /** A-05：一键定位到只读临时智能夹 */
        view?: {
          missing?: boolean
          thumbFailed?: boolean
          thumbPending?: boolean
          vectorMissing?: boolean
          analysisFailed?: boolean
        }
      }>
      analysisFailures: Array<{
        photoId: string
        fileName: string
        filePath: string
        stage: string
        error: string
        at: number
      }>
      storage: {
        byKind: Array<{ label: string; count: number; bytes: number }>
        byExt: Array<{ label: string; count: number; bytes: number }>
        byFolder: Array<{ label: string; count: number; bytes: number }>
        byYear: Array<{ label: string; count: number; bytes: number }>
        topFiles: Array<{ id: string; fileName: string; filePath: string; size: number }>
        thumbBytes: number
        thumbFiles: number
        orphanThumbBytes: number
        orphanThumbDirs: number
      }
      backup: {
        enabled: boolean
        lastAt: number | null
        intervalDays: number
        keep: number
        count: number
      }
    }>
    checkDb: () => Promise<{
      ok: boolean
      integrity: string[]
      quickCheck: string[]
      foreignKeyViolations: Array<{
        table: string
        rowid: number
        parent: string
        fkid: number
      }>
      pageCount: number
      freelistPages: number
      pageSize: number
      reclaimableBytes: number
      elapsedMs: number
    }>
    optimizeDb: () => Promise<{
      ok: boolean
      elapsedMs: number
      checkpoint: { busy: number; log: number; checkpointed: number } | null
    }>
    /** H-10：月度自动 quick_check 状态 */
    getAutoCheck: () => Promise<{ lastAt: number | null; ok: boolean | null; intervalDays: number }>
    /** H-10：立即跑一次 quick_check 并落状态 */
    runAutoCheck: () => Promise<{
      lastAt: number | null
      ok: boolean | null
      intervalDays: number
      ran: boolean
      error?: string
    }>
    /** H-10：空闲页 ≥20% 且可回收 ≥20MB 才真正 VACUUM */
    vacuumDb: () => Promise<{
      ok: boolean
      skipped: boolean
      reason?: string
      elapsedMs?: number
      pageCountBefore?: number
      reclaimableBytesBefore?: number
      pageCount?: number
      freelistPages?: number
      reclaimableBytes?: number
      ratio?: number
    }>
    pruneThumbs: (opts?: { maxBytes?: number }) => Promise<{
      removedOrphanDirs: number
      removedFiles: number
      freedBytes: number
      totalBytes: number
    }>
    /** H-06：缓存容量上限（MB）与上次自动整理时间 */
    getThumbCacheConfig: () => Promise<{ limitMb: number; lastAutoPruneAt: number }>
    /** H-06：设置上限并立即按新上限整理一次 */
    setThumbCacheLimit: (mb: number) => Promise<{
      limitMb: number
      result: {
        removedOrphanDirs: number
        removedFiles: number
        freedBytes: number
        totalBytes: number
      }
    }>
    /** H-06：重建缺失的 256 缩略图（只图片，单次最多 200） */
    rebuildThumbs: (limit?: number) => Promise<{
      scanned: number
      rebuilt: number
      failed: number
      skipped: number
    }>
  }
  /** 阶段 5.1 插件系统 */
  plugins: {
    list: () => Promise<
      Array<{
        id: string
        name: string
        version: string
        category: 'inspector' | 'format' | 'window' | 'development'
        entry: string
        formats: string[]
        dir: string
      }>
    >
    getExtraDir: () => Promise<string>
    setExtraDir: (dir: string) => Promise<unknown>
    pickExtraDir: () => Promise<unknown>
    readAsset: (
      pluginId: string,
      relativePath: string
    ) => Promise<{ ok: true; content: string } | { ok: false; error: string }>
    listBuiltin: () => Promise<
      Array<{
        id: string
        name: string
        version: string
        category: 'inspector' | 'format' | 'window' | 'development'
        entry: string
        description?: string
        permissions?: string[]
        formats: string[]
        dir: string
      }>
    >
    installBuiltin: (id: string) => Promise<{ ok: boolean; error?: string }>
    // 插件中心（D-025）：启停 / 卸载 / 导入 / 全量视图
    setEnabled: (id: string, enabled: boolean) => Promise<{ ok: boolean; error?: string }>
    uninstall: (id: string) => Promise<{ ok: boolean; error?: string }>
    importPlugin: (
      zipPath: string,
      expectedSha256?: string,
      allowUntrusted?: boolean
    ) => Promise<{ ok: boolean; id?: string; error?: string }>
    listAll: () => Promise<
      Array<{
        id: string
        name: string
        version: string
        category: 'inspector' | 'format' | 'window' | 'development'
        entry: string
        formats: string[]
        dir: string
        enabled: boolean
        source: 'builtin' | 'imported' | 'dev'
      }>
    >
    /** 选 .leafplugin 文件（null = 用户取消；不落盘） */
    pickPluginZip: () => Promise<string | null>
    /** 两段式第一段：解析包元数据（含权限清单），不落盘 */
    inspectPlugin: (zipPath: string) => Promise<{
      ok: boolean
      error?: string
      meta?: {
        id: string
        name: string
        version: string
        category: 'inspector' | 'format' | 'window' | 'development'
        description?: string
        permissions: string[]
        sha256: string
        signature: 'verified' | 'unsigned'
        publisher?: string
        fingerprint?: string
        publisherKnown?: boolean
      }
    }>
    /** 两段式第二段：确认后落盘；哈希不一致/签名无效/发布者换钥均拒绝 */
    importPlugin: (
      zipPath: string,
      expectedSha256?: string,
      allowUntrusted?: boolean
    ) => Promise<{ ok: boolean; id?: string; error?: string }>
    /** M-07：host API 调用审计（含被拒绝的调用） */
    audit: (
      pluginId: string,
      method: string,
      allowed: boolean,
      detail?: string
    ) => Promise<{ ok: boolean; error?: string }>
    /** M-06：下载 .leafplugin 到临时目录（不安装；随后走 inspect/confirm/import） */
    downloadPlugin: (
      url: string,
      expectedSha256?: string
    ) => Promise<{ ok: boolean; path?: string; sha256?: string; error?: string }>
    /** M-06：拉静态 registry（JSON 数组或 { plugins: [...] }） */
    fetchRegistry: (url: string) => Promise<{
      ok: boolean
      entries?: Array<{
        id: string
        name: string
        version: string
        url: string
        sha256?: string
        description?: string
        category?: 'inspector' | 'format' | 'window' | 'development'
        permissions?: string[]
      }>
      skipped?: number
      error?: string
    }>
  }
  /** 阶段 4.4 监控文件夹自动导入 */
  watchedFolders: {
    list: () => Promise<string[]>
    add: (folder: string) => Promise<string[]>
    remove: (folder: string) => Promise<string[]>
    setEnabled: (on: boolean) => Promise<boolean>
  }
  /** F16：库定时备份 */
  backup: {
    getConfig: () => Promise<{
      enabled: boolean
      intervalDays: number
      keep: number
      lastAt: number | null
      dir: string
    }>
    setConfig: (patch: { enabled?: boolean; intervalDays?: number; keep?: number }) => Promise<{
      enabled: boolean
      intervalDays: number
      keep: number
      lastAt: number | null
      dir: string
    }>
    runNow: () => Promise<{
      ok: boolean
      file?: string
      error?: string
      encrypted?: boolean
      sha256?: string
      warning?: string
    }>
    openDir: () => Promise<boolean>
    exportDb: () => Promise<string | null>
    importDb: () => Promise<{ imported: boolean; filePath: string | null }>
    factoryReset: () => Promise<boolean>
    estimateSnapshot: () => Promise<{
      bytes: number
      files: number
      dirs: Array<{ name: string; bytes: number; files: number }>
    }>
    createSnapshot: () => Promise<{
      created: boolean
      dir: string | null
      bytes?: number
      files?: number
    }>
    restoreSnapshot: () => Promise<{
      restored: boolean
      dir: string | null
      backups?: string[]
    }>
  }
  /** F8：剪贴板常驻监听自动导入 */
  clipboardWatch: {
    getEnabled: () => Promise<boolean>
    setEnabled: (on: boolean) => Promise<boolean>
    getState: () => Promise<{ enabled: boolean; paused: boolean }>
    setPaused: (paused: boolean) => Promise<{ enabled: boolean; paused: boolean }>
    /** C-09：按前台应用排除（换行/逗号分隔，返回清洗后的清单） */
    getExcludedApps: () => Promise<string>
    setExcludedApps: (raw: string) => Promise<string>
  }
  /** F11：库存储模式 / 断链 / 迁移 */
  storage: {
    scanMissing: () => Promise<{
      ok: boolean
      missing?: number
      restored?: number
      scanned?: number
      /** 扫完仍然缺文件的那几条 —— 处置按钮只在它 > 0 时出现 */
      remaining?: number
      error?: string
    }>
    relinkPhoto: (id: string) => Promise<{ ok: boolean; photo?: unknown; error?: string }>
    relinkMissingFromFolder: () => Promise<{
      ok: boolean
      matched?: number
      unmatched?: number
      failed?: number
      unmatchedNames?: string[]
      error?: string
    }>
    moveMissingToTrash: () => Promise<{ ok: boolean; removed: number; error?: string }>
    migrateIntoLibrary: (dryRun: boolean) => Promise<{
      ok: boolean
      scanned?: number
      candidates?: number
      totalSize?: number
      copied?: number
      failed?: number
      error?: string
    }>
    /** F17：库目录移动修复（dryRun 先行统计） */
    repairMovedLibrary: (
      oldRoot: string,
      dryRun: boolean
    ) => Promise<{
      ok: boolean
      missing?: number
      repairable?: number
      repaired?: number
      error?: string
    }>
  }
  tag: {
    getTags: () => Promise<Tag[]>
    getTagById: (id: string) => Promise<Tag | undefined>
    addTag: (name: string, opts?: { parentId?: string; isGroup?: boolean }) => Promise<Tag>
    updateTag: (
      id: string,
      updates: Partial<Omit<Tag, 'id' | 'createdAt'>>
    ) => Promise<Tag | undefined>
    deleteTag: (id: string, opts?: { cascadeChildren?: boolean }) => Promise<boolean>
    /** F19：多标签合并为一个（批量重命名语义） */
    mergeTags: (ids: string[], name: string) => Promise<Tag>
    getTagsByIds: (ids: string[]) => Promise<Tag[]>
    /** 028（Eagle 标签管理复刻）：批量设常用 / 群组排序 / 解散群组 */
    setTagsStarred: (ids: string[], starred: boolean) => Promise<boolean>
    setGroupsOrder: (orderedIds: string[]) => Promise<boolean>
    dissolveGroup: (groupId: string) => Promise<boolean>
  }
  preferences: {
    getEditorSettings: () => Promise<EditorSettings>
    updateEditorSettings: (updates: Partial<EditorSettings>) => Promise<EditorSettings>
    getTheme: () => Promise<'light' | 'dark' | 'auto'>
    setTheme: (theme: 'light' | 'dark' | 'auto') => Promise<void>
    /** 订阅主题变更广播（多窗口同步，BUGS.md B4）；返回取消订阅函数 */
    onThemeChanged: (cb: (theme: 'light' | 'dark' | 'auto') => void) => () => void
    getPreferences: () => Promise<Preferences>
    isOnboardingCompleted: () => Promise<boolean>
    setOnboardingCompleted: () => Promise<void>
    resetOnboarding: () => Promise<void>
    getFavoriteModules: () => Promise<string[]>
    setFavoriteModules: (ids: string[]) => Promise<void>
    getMetadataKeywordsAsTags: () => Promise<boolean>
    setMetadataKeywordsAsTags: (enabled: boolean) => Promise<boolean>
  }
  /** G-02：应用内快捷键配置 */
  shortcuts: {
    getConfig: () => Promise<{ defs: ShortcutDef[]; values: Record<string, string> }>
    setConfig: (map: Record<string, string>) => Promise<ShortcutValidationResult>
    resetConfig: () => Promise<{ defs: ShortcutDef[]; values: Record<string, string> }>
    exportConfig: () => Promise<{ ok: boolean; canceled?: boolean; path?: string }>
    importConfig: () => Promise<ShortcutValidationResult & { canceled?: boolean }>
    onChanged: (cb: () => void) => () => void
  }
  update: {
    check: () => Promise<UpdateStatus>
    download: () => Promise<void>
    install: () => void
    getStatus: () => Promise<UpdateStatus>
    getCurrentVersion: () => Promise<string>
    /** K-06：稳定版 / 测试版通道 */
    getChannel: () => Promise<'stable' | 'beta'>
    setChannel: (channel: 'stable' | 'beta') => Promise<{ ok: true } | { ok: false; error: string }>
    onEvent: (cb: (e: UpdateEvent) => void) => () => void
  }
  system: {
    info: () => Promise<SystemInfo>
    /** H-11：本地性能面板（主进程内存/CPU/库体积/素材数） */
    getPerfStats: () => Promise<{
      generatedAt: number
      rssBytes: number
      heapUsedBytes: number
      heapTotalBytes: number
      externalBytes: number
      cpuPercent: number
      dbBytes: number
      walBytes: number
      photoCount: number
    }>
    /** F-08：FFmpeg 版本 + AV1 解码/编码 + HDR 色调映射能力 */
    ffmpegInfo: () => Promise<{
      path: string
      version: string | null
      av1Decode: boolean
      av1Encode: boolean
      hdrTonemap: boolean
      error?: string
    }>
    /** F7：剪藏扩展目录（不存在返回 null） */
    getExtensionDir: () => Promise<string | null>
    openPath: (p: string) => Promise<boolean>
    openExternal: (url: string) => Promise<boolean>
    /** 拉起 macOS 分享面板；面板不可用返回 false（调用方回退复制降级） */
    shareFiles: (paths: string[]) => Promise<boolean>
    pickApp: () => Promise<string | null>
    openWith: (filePath: string, appPath: string) => Promise<boolean>
    listFileManagers: () => Promise<Array<{ name: string; appPath: string }>>
    revealInApp: (filePath: string, appPath: string) => Promise<boolean>
  }
  log: {
    /** I-13：导出前预览（计数 + 最近几条脱敏样本） */
    preview: () => Promise<LogPreview>
    export: (options?: { onlyErrors?: boolean }) => Promise<string | null>
    /** K-08：诊断包（运行环境 + 脱敏日志 + DB 摘要） */
    exportDiagnostics: () => Promise<string | null>
    /** I-14：本地崩溃报告开关（默认关） */
    getCrashReporting: () => Promise<boolean>
    setCrashReporting: (enabled: boolean) => Promise<boolean>
    listCrashes: () => Promise<Array<{ file: string; bytes: number; mtime: number }>>
    openCrashDir: () => Promise<string>
    getMode: () => Promise<TelemetryMode>
    setMode: (mode: TelemetryMode) => Promise<TelemetryMode>
    /** J-09：渲染层未捕获错误/未处理 Promise 上报到主进程日志 */
    renderer: (payload: {
      level: 'warn' | 'error'
      message: string
      stack?: string
    }) => Promise<boolean>
  }
  // leaf:// 深链（形状与校验都在 @shared/deepLink）
}
