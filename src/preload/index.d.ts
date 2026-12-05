import type { UpdateEvent, UpdateStatus } from '../renderer/src/types/update'
import type { SmartAlbumRules } from '@shared/smartAlbumRules'
import type { ClipAudit, FolderDeleteImpact, FolderDeleteResult, LogPreview } from '@shared/types'
import type { VectorStatus } from '@shared/vectorTypes'
import type { AnnotationInput, PhotoAnnotation } from '@shared/annotations'
import type {
  WallpaperAssessResult,
  WallpaperSetOptions,
  WallpaperSetResult
} from '@shared/wallpaper'
import type { ImportDuplicatePolicy, ImportFailure, ImportReport } from '@shared/importTypes'
import type { AiTagPolicy } from '@shared/aiTags'
import type { ShortcutDef } from '@shared/shortcut'

export type { ImportDuplicatePolicy, ImportFailure, ImportReport }
export type { AiTagPolicy }

/** E-12：AI 生成描述写入策略 */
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

export interface API {
  /** 二十四轮：Electron 32+ 移除 File.path，拖拽导入经 webUtils 换取磁盘路径 */
  getPathForFile: (file: File) => string
  /** 设为桌面壁纸：主进程按目标屏适配（cover / 模糊底 / 原图）后设置 */
  setWallpaper: (
    filePath: string,
    screen?: 'all' | 'main' | number,
    options?: WallpaperSetOptions
  ) => Promise<WallpaperSetResult>
  /** 壁纸适配预检：每台屏一份判定结果，不改桌面也不写缓存 */
  assessWallpaper: (filePath: string) => Promise<WallpaperAssessResult>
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
  onAppDeepLink: (cb: (t: { kind: 'item' | 'folder'; id: string }) => void) => () => void
  takeAppDeepLink: () => Promise<{ kind: 'item' | 'folder'; id: string } | null>
  // K-05：文件关联（用 Leaf 打开）
  onAppOpenFiles: (cb: (paths: string[]) => void) => () => void
  takeAppOpenFiles: () => Promise<string[]>
  /** G-14：可配置全局快捷键（默认关闭；保存即重注册） */
  getGlobalShortcuts: () => Promise<{
    search: { enabled: boolean; accelerator: string }
    importFiles: { enabled: boolean; accelerator: string }
  }>
  setGlobalShortcuts: (config: {
    search: { enabled: boolean; accelerator: string }
    importFiles: { enabled: boolean; accelerator: string }
  }) => Promise<{
    ok: boolean
    errors: Partial<Record<'search' | 'importFiles', string>>
  }>
  onAppOpenCommandPalette: (cb: () => void) => () => void
  onAppOpenSettings: (cb: () => void) => () => void
  onAppOpenAbout: (cb: () => void) => () => void
  onAppOpenHelp: (cb: () => void) => () => void
  onAppMenuAction: (
    cb: (e: {
      action: string
      /** synthesize-shortcut 专用：要求渲染层合成 keydown（见 appMenu.editWithSynth） */
      key?: string
      code?: string
      metaKey?: boolean
      ctrlKey?: boolean
    }) => void
  ) => () => void
  platform: {
    setDockBadge: (text: string | number | null) => Promise<void>
    setProgressBar: (fraction: number) => Promise<void>
    requestUserAttention: (level: 'critical' | 'informational') => Promise<void>
  }

  createNewWindow: (route: string) => Promise<boolean>
  /** F-14：双屏演示者视图（第二块屏铺满，单屏窗口化） */
  presenter: {
    open: (state: {
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle?: string
      playing?: boolean
      intervalMs?: number
    }) => Promise<{ ok: boolean; displayCount: number; fullscreen: boolean }>
    update: (state: {
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle?: string
      playing?: boolean
      intervalMs?: number
    }) => Promise<{ ok: boolean }>
    getState: () => Promise<{
      photoId: string
      title: string
      index: number
      total: number
      imageUrl: string
      nextTitle: string
      playing: boolean
      intervalMs: number
      updatedAt: number
    } | null>
    close: () => Promise<{ ok: boolean }>
    command: (cmd: 'prev' | 'next' | 'toggle' | 'close') => void
    onState: (
      cb: (state: {
        photoId: string
        title: string
        index: number
        total: number
        imageUrl: string
        nextTitle: string
        playing: boolean
        intervalMs: number
        updatedAt: number
      }) => void
    ) => () => void
    onCommand: (cb: (cmd: 'prev' | 'next' | 'toggle' | 'close') => void) => () => void
    onClosed: (cb: () => void) => () => void
  }
  /** G-08：统一任务注册表（导入/索引/备份/合并） */
  tasks: {
    list: () => Promise<
      Array<{
        id: string
        kind: 'import' | 'index' | 'backup' | 'merge' | 'export'
        title: string
        status: 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
        current: number
        total: number
        detail: string
        startedAt: number
        updatedAt: number
        speedPerSec: number
        etaSec: number | null
        failedItems: string[]
        pausable: boolean
        cancellable: boolean
        error: string
      }>
    >
    cancel: (id: string) => Promise<boolean>
    setPaused: (id: string, paused: boolean) => Promise<boolean>
  }
  // DeepSeek 文本模型（D-017）+ 视觉打标（M3 看图工作流）
  ai: {
    config: () => Promise<{
      configured: boolean
      deepseekKeyConfigured: boolean
      model: string
      hint: string
      /** E-04/E-02：文本任务 provider 与端点/模型 */
      text: AiTextProviderConfig
      /** E-02：全部 provider 的当前配置（Key 只回末 4 位） */
      textProviders: AiTextProviderRegistryItem[]
      vision: {
        /** 视觉模型名（OpenAI 兼容端点，如 DeepSeek-VL2 托管档）；空 = 未配置 */
        model: string
        /** 端点覆盖；空 = 用 DeepSeek 主端点 */
        endpoint: string
        enabled: boolean
        /** 模型名 + 开关 + 主 Key 齐备（能力入口据此出现/缺席） */
        configured: boolean
      }
      /** E-09：入库自动视觉打标（按库 opt-in，默认关） */
      autoVisionOnImport: boolean
    }>
    textConfig: () => Promise<AiTextProviderConfig>
    /** E-02：Provider registry（DeepSeek/OpenAI/Ollama/LM Studio） */
    providers: () => Promise<AiTextProviderRegistryItem[]>
    setTextConfig: (cfg: {
      provider?: AiTextProviderId
      endpoint?: string
      localEndpoint?: string
      model?: string
      localModel?: string
      fallback?: boolean
      priceInput?: number
      priceOutput?: number
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    setKey: (
      key: string,
      provider?: AiTextProviderId
    ) => Promise<{ ok: true } | { ok: false; error: string }>
    clearKey: (provider?: AiTextProviderId) => Promise<{ ok: true } | { ok: false; error: string }>
    test: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>
    setAutoVision: (enabled: boolean) => Promise<{ ok: true }>
    /** E-05：AI 调用用量/成本统计（按库） */
    usage: () => Promise<{
      calls: number
      failures: number
      promptTokens: number
      completionTokens: number
      avgLatencyMs: number
      pricing: { inputPerMillion: number; outputPerMillion: number }
      estimatedCost: number
      budgetCny: number
      budgetExceeded: boolean
      byTask: Record<
        'text' | 'vision',
        {
          calls: number
          failures: number
          promptTokens: number
          completionTokens: number
          estimatedCost: number
        }
      >
      byModel: Array<{
        model: string
        calls: number
        failures: number
        promptTokens: number
        completionTokens: number
        estimatedCost: number
      }>
      recent: Array<{
        at: number
        task: 'text' | 'vision'
        model: string
        prompt: number
        completion: number
        durationMs: number
        ok: boolean
        error?: string
      }>
    }>
    pricing: () => Promise<{ inputPerMillion: number; outputPerMillion: number }>
    setPricing: (pricing: {
      inputPerMillion: number
      outputPerMillion: number
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    clearUsage: () => Promise<{ ok: true }>
    /** E-05：成本预算（元）；0 = 不限额 */
    budget: () => Promise<number>
    setBudget: (value: number) => Promise<{ ok: true } | { ok: false; error: string }>
    /** E-21：仅本地处理开关（开启后远程 AI 全部停用） */
    localOnly: () => Promise<boolean>
    setLocalOnly: (enabled: boolean) => Promise<{ ok: true }>
    /** E-04：探测 Ollama / LM Studio / llama.cpp 的 /v1 兼容端点 */
    probeLocalModels: () => Promise<
      Array<{
        id: 'ollama' | 'lmstudio' | 'llamacpp'
        name: string
        endpoint: string
        available: boolean
        models: string[]
        error?: string
      }>
    >
    /** E-04：一键拉取 Ollama 推荐模型（默认 qwen2.5:3b） */
    pullLocalModel: (
      model?: string
    ) => Promise<{ ok: boolean; model: string; status?: string; error?: string }>
    setVisionConfig: (cfg: {
      model: string
      endpoint: string
      enabled: boolean
    }) => Promise<{ ok: true } | { ok: false; error: string }>
    testVision: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>
    /** E-12：AI 描述写入策略（默认 empty-only） */
    getDescriptionPolicy: () => Promise<DescriptionPolicy>
    setDescriptionPolicy: (
      policy: DescriptionPolicy
    ) => Promise<{ ok: true } | { ok: false; error: string }>
    /** E-11：AI 标签去污策略（归一化/同义/黑名单/置信度/上限） */
    getTagPolicy: () => Promise<AiTagPolicy>
    setTagPolicy: (policy: AiTagPolicy) => Promise<{ ok: true } | { ok: false; error: string }>
    batchMeta: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-06：只写描述或只加标签（动作宏步骤拆分） */
    batchField: (
      ids: string[],
      field: 'description' | 'tags'
    ) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-06：按内容归入现有文件夹（模型只返回文件夹名） */
    batchClassify: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    batchVision: (ids: string[]) => Promise<{
      done: number
      skipped: number
      failed: number
      failedIds: string[]
      tokens: { prompt: number; completion: number }
      requested: number
      cancelled: boolean
    }>
    /** E-07：执行前预览最多 10 条「描述/标签」差异（已付过的模型调用会被同批复用） */
    previewMeta: (
      ids: string[],
      mode?: 'text' | 'vision'
    ) => Promise<{
      items: Array<{
        id: string
        fileName: string
        descriptionBefore: string
        descriptionAfter: string
        tagsBefore: string[]
        tagsAfter: string[]
        error?: string
      }>
      sampled: number
      total: number
    }>
    batchUndoInfo: () => Promise<{
      available: boolean
      at: number
      count: number
      label: string
    }>
    undoBatchMeta: () => Promise<{ ok: boolean; restored: number; error?: string }>
    batchState: () => Promise<{
      running: boolean
      paused: boolean
      cancelled: boolean
      done: number
      total: number
    }>
    pauseBatch: () => Promise<{ ok: boolean; error?: string }>
    resumeBatch: () => Promise<{ ok: boolean; error?: string }>
    cancelBatch: () => Promise<{ ok: boolean; error?: string }>
    onBatch: (callback: (p: { done: number; total: number; phase: string }) => void) => () => void
    tagStructure: () => Promise<
      | {
          ok: true
          suggestions: Array<{
            kind: 'merge' | 'parent' | 'rename'
            from: string
            to: string
            reason: string
          }>
        }
      | { ok: false; error: string }
    >
    renamePattern: (
      instruction: string,
      samples: string[]
    ) => Promise<{ ok: true; pattern: string } | { ok: false; error: string }>
    suggestMeta: (photoId: string) => Promise<{
      ok: boolean
      error?: string
      description?: string
      tags?: string[]
    }>
  }

  // 图片管理相关 API
  photos: {
    getAll: () => Promise<Photo[]>
    getByDateSection: () => Promise<Array<{ dateSection: string; photos: Photo[] }>>
    getDateSections: () => Promise<string[]>
    add: (filePath: string, metadata?: { width?: number; height?: number }) => Promise<Photo>
    addMultiple: (
      filePaths: string[],
      metadataMap?: Record<string, { width?: number; height?: number }>,
      duplicatePolicy?: ImportDuplicatePolicy
    ) => Promise<ImportReport<Photo>>
    getById: (id: string) => Promise<Photo | undefined>
    getByPath: (filePath: string) => Promise<Photo | undefined>
    update: (
      id: string,
      updates: Partial<
        Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
      >
    ) => Promise<Photo | undefined>
    delete: (id: string) => Promise<boolean>
    deleteMultiple: (ids: string[]) => Promise<number>
    search: (query: string, alias?: boolean) => Promise<Photo[]>
    filterByTags: (tags: string[]) => Promise<Photo[]>
    getFavorites: () => Promise<Photo[]>
    toggleFavorite: (id: string) => Promise<Photo | undefined>
    addTag: (id: string, tag: string) => Promise<Photo | undefined>
    removeTag: (id: string, tag: string) => Promise<Photo | undefined>
    addTagToMultiple: (ids: string[], tag: string) => Promise<number>
    removeTagFromMultiple: (ids: string[], tag: string) => Promise<number>
    getAllTags: () => Promise<string[]>
    getCount: () => Promise<number>
    /** 阶段 4.5 统计面板 */
    getStats: () => Promise<{
      total: number
      favorites: number
      totalSize: number
      totalDuration: number
      byKind: Record<string, number>
      byFormat: Array<{ format: string; count: number }>
      bySize: Array<{ label: string; count: number }>
      importTrend: Array<{ month: string; count: number }>
      ratingDist: Array<{ rating: number; count: number }>
    }>
    clearAll: (expectedTotal?: number) => Promise<boolean>
    setRating: (id: string, rating: number) => Promise<Photo | undefined>
    setDescription: (id: string, description: string) => Promise<Photo | undefined>
    updatePhotos: (
      ids: string[],
      updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
    ) => Promise<Photo[]>
    getRecycleBin: () => Promise<Photo[]>
    /** 分页化阶段 1（docs/PAGINATION_DESIGN.md）：语义参数进、Page 出，where 由主进程构造 */
    getPage: (req: {
      view: 'all' | 'trash' | 'favorites' | 'folder' | 'search'
      folderId?: string
      /** 全局搜索词（FTS5 + 标签名；阶段 3 全局语义） */
      query?: string
      /** LibrarySort id 或旧列名 */
      sort?: string
      desc?: boolean
      cursor?: string
      limit?: number
      /** 阶段 3：筛选维度语义 spec */
      filters?: SmartAlbumRules
      /** D-04：关闭拼音/繁简/同义词/纠错扩展 */
      alias?: boolean
    }) => Promise<PhotoPage>
    restoreMultiple: (ids: string[]) => Promise<number>
    clearRecycleBin: () => Promise<string[]>
    /** B-13：按保留期清理回收站，days<=0 = 关闭 */
    purgeOldTrash: (days: number) => Promise<string[]>
    listSmartAlbums: () => Promise<SmartAlbum[]>
    /** B-08：异步计数（主进程 COUNT(*) + 15s 缓存，任何写入自动失效） */
    smartAlbumCounts: (ids: string[]) => Promise<Record<string, number>>
    /** M4 嵌套智能夹：create/update 带 parent（null = 根级）；moveSmartAlbum 供侧栏右键移动 */
    createSmartAlbum: (
      name: string,
      rules: SmartAlbumRules,
      parentId?: string | null
    ) => Promise<SmartAlbum>
    updateSmartAlbum: (
      id: string,
      updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null }
    ) => Promise<SmartAlbum | undefined>
    moveSmartAlbum: (id: string, parentId: string | null) => Promise<SmartAlbum | undefined>
    deleteSmartAlbum: (id: string) => Promise<boolean>
    getSmartAlbumPhotos: (id: string) => Promise<Photo[]>
    /** M4：scope 带「待定父级」时实时计数按「子级 AND 祖先链」口径 */
    queryPhotosByRules: (
      rules: SmartAlbumRules,
      scope?: { parentId?: string | null; excludeId?: string }
    ) => Promise<Photo[]>
    findSimilar: (
      photoId: string,
      threshold?: number
    ) => Promise<Array<{ photo: Photo; distance: number }>>
    getDuplicateGroups: (
      threshold?: number,
      opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
    ) => Promise<Photo[][]>
    listPhotoFolders: () => Promise<PhotoFolder[]>
    createPhotoFolder: (name: string, parentId?: string | null) => Promise<PhotoFolder>
    renamePhotoFolder: (id: string, name: string) => Promise<PhotoFolder | undefined>
    /** 删除文件夹：返回 10 秒撤销 token 与影响数 */
    deletePhotoFolder: (id: string, deleteImages: boolean) => Promise<FolderDeleteResult>
    getFolderDeleteImpact: (id: string) => Promise<FolderDeleteImpact | null>
    restorePhotoFolder: (undoToken: string) => Promise<boolean>
    movePhotoFolder: (id: string, parentId: string | null) => Promise<void>
    setFolderIcon: (id: string, icon: string | null) => Promise<void>
    getFolderAutoTags: (id: string) => Promise<string[]>
    setFolderAutoTags: (id: string, tags: string[]) => Promise<void>
    /** F10：自由网格摆放（逐文件夹画布坐标） */
    getFreeformPositions: (
      folderId: string
    ) => Promise<Array<{ photoId: string; x: number; y: number; scale: number }>>
    setFreeformPositions: (
      folderId: string,
      items: Array<{ photoId: string; x: number; y: number; scale: number }>
    ) => Promise<void>
    assignPhotosToFolder: (folderId: string | null, photoIds: string[]) => Promise<number>
    getFolderPhotos: (folderId: string) => Promise<Photo[]>
    renamePhotos: (
      items: Array<{ id: string; pattern?: string; start?: number; name?: string }>
    ) => Promise<{
      renamed: Array<{ id: string; fileName: string; filePath: string }>
      conflicts: Array<{ id: string; fileName: string }>
    }>
    copyToClipboard: (filePaths: string[]) => Promise<boolean>
    convertPhotosToWebP: (ids: string[]) => Promise<{ count: number }>
    /** 右键「刷新缩略图 / 重新分析颜色」 */
    reanalyzeAssets: (
      ids: string[],
      opts?: { thumbs?: boolean; palette?: boolean }
    ) => Promise<{ ok: number; failed: string[] }>
    reextractVideoCover: (ids: string[]) => Promise<{ ok: number }>
    createCollage: (ids: string[]) => Promise<{
      ok: boolean
      error?: string
      photoId?: string
      filePath?: string
    }>
    copyVideoFrame: (id: string) => Promise<{ ok: boolean; error?: string }>
    saveVideoFrame: (id: string) => Promise<{
      ok: boolean
      error?: string
      photoId?: string
      filePath?: string
    }>
    /** F3：批量格式转换（webp/png/jpg/avif + 质量/最大宽度），产物入库为新素材 */
    convertPhotos: (
      ids: string[],
      opts: {
        format: 'webp' | 'png' | 'jpg' | 'avif'
        quality?: number
        maxWidth?: number
        nameMode?: 'timestamp' | 'suffix'
      }
    ) => Promise<{ count: number }>
    /** M-03：从同名 XMP 回读评分/描述/关键词；missing=没有 sidecar */
    applyXmpSidecars: (
      ids: string[]
    ) => Promise<{ updated: number; missing: number; failed: number }>
    addBookmark: (url: string, title?: string) => Promise<Photo>
    /** C-02：批量收藏，逐条返回；进度走 onBookmarkBatchProgress */
    addBookmarksBatch: (raw: string) => Promise<{
      items: BookmarkBatchItem[]
      cancelled: boolean
    }>
    cancelBookmarkBatch: () => Promise<boolean>
    onBookmarkBatchProgress: (
      cb: (p: { done: number; total: number; current?: string; item?: BookmarkBatchItem }) => void
    ) => () => void
    showInFolder: (filePath: string) => Promise<void>
    reverseGeocode: (
      lat: number,
      lon: number
    ) => Promise<{ city: string; displayName: string } | null>
    lockIsEnabled: () => Promise<boolean>
    lockSetPassword: (password: string, oldPassword?: string) => Promise<void>
    lockVerify: (password: string) => Promise<boolean>
    lockClear: (password: string) => Promise<boolean>
    lockLock: () => Promise<void>
    fontInfo: (filePath: string) => Promise<{
      familyName: string
      subfamilyName: string
      fullName: string
      variationAxes: Array<{
        tag: string
        name: string
        min: number
        default: number
        max: number
      }>
    } | null>
    /** F-05：系统已安装字体族（缓存，首次可能稍慢） */
    installedFontFamilies: () => Promise<string[]>
    fontGlyphs: (
      filePath: string,
      codePoints: number[]
    ) => Promise<{ ok: true; missing: number[] } | { ok: false; error: string }>
    /** F12/D-12：OCR 文字识别 */
    ocrStatus: () => Promise<{
      enabled: boolean
      pending: number
      ready: boolean
      languages: string[]
      minConfidence: number
      pendingTotal: number
    }>
    setOcrEnabled: (on: boolean) => Promise<{
      enabled: boolean
      pending: number
      ready: boolean
      languages: string[]
      minConfidence: number
      pendingTotal: number
    }>
    setOcrLanguages: (languages: string[]) => Promise<{
      enabled: boolean
      pending: number
      ready: boolean
      languages: string[]
      minConfidence: number
      pendingTotal: number
    }>
    setOcrMinConfidence: (value: number) => Promise<{
      enabled: boolean
      pending: number
      ready: boolean
      languages: string[]
      minConfidence: number
      pendingTotal: number
    }>
    runOcr: () => Promise<{ queued: number }>
    /** 文档正文抽取（officeparser；无 ready 概念，解析器是纯 JS） */
    docTextStatus: () => Promise<{
      enabled: boolean
      pending: number
      pendingTotal: number
    }>
    setDocTextEnabled: (on: boolean) => Promise<{
      enabled: boolean
      pending: number
      pendingTotal: number
    }>
    runDocText: () => Promise<{ queued: number }>
    /** F-03：Office 文档转无脚本 HTML（只接受库内 id） */
    officePreview: (
      id: string
    ) => Promise<{ ok: true; html: string; warnings: string[] } | { ok: false; error: string }>
    /** E-10：单素材分析阶段重试/忽略 */
    retryAnalysis: (
      id: string,
      stage: 'thumb' | 'ocr' | 'doc' | 'vector' | 'vision'
    ) => Promise<{ ok: boolean; error?: string }>
    ignoreAnalysis: (
      id: string,
      stage: 'thumb' | 'ocr' | 'doc' | 'vector' | 'vision'
    ) => Promise<{ ok: boolean; error?: string }>
    /** H-12：后台处理队列状态/暂停/重跑失败 */
    getProcessingState: () => Promise<{
      paused: boolean
      pending: number
      running: number
    } | null>
    setProcessingPaused: (paused: boolean) => Promise<boolean>
    retryFailedProcessing: () => Promise<number>
    cancelProcessing: () => Promise<number>
    chooseCustomThumbnail: (
      id: string
    ) => Promise<{ ok: boolean; canceled?: boolean; error?: string }>
    clearCustomThumbnail: (id: string) => Promise<{ ok: boolean }>
    /** F-12：非破坏裁切封面；rect 为 0–1 归一化框 */
    setCropThumbnail: (
      id: string,
      rect: { x: number; y: number; w: number; h: number }
    ) => Promise<{
      ok: boolean
      error?: string
      rect?: { x: number; y: number; w: number; h: number }
    }>
    getCropThumbnail: (id: string) => Promise<{
      rect: { x: number; y: number; w: number; h: number }
      sourceWidth: number
      sourceHeight: number
      updatedAt: number
    } | null>
    clearCropThumbnail: (id: string) => Promise<{ ok: boolean }>
    /** E-22：外部 AI 编辑器（rembg / Real-ESRGAN / IOPaint）是否安装 */
    listExternalEditors: () => Promise<
      Array<{ id: 'rembg' | 'upscale' | 'erase'; name: string; available: boolean; hint: string }>
    >
    /** E-22：运行一次外部 AI 编辑，产物作为新素材入库（原图保留） */
    runExternalEdit: (
      id: string,
      preset: 'rembg' | 'upscale' | 'erase'
    ) => Promise<{ ok: boolean; error?: string; photoId?: string; outputPath?: string }>
    /** F18：ZIP 内容浏览 */
    listZipEntries: (
      id: string,
      parentPath?: string
    ) => Promise<{
      ok: boolean
      error?: string
      entries: Array<{ name: string; size: number; isDir: boolean; encrypted: boolean }>
    }>
    extractZipEntry: (
      id: string,
      entryName: string,
      parentPath?: string
    ) => Promise<{ ok: boolean; error?: string; mime?: string; dataUrl?: string }>
    readTextFile: (
      filePath: string,
      maxBytes?: number
    ) => Promise<{ ok: true; content: string } | { ok: false; error: string }>
    clipServer: {
      getConfig: () => Promise<{
        running: boolean
        port: number | null
        token: string | null
      }>
      /** I-11：鉴权失败/封禁与成功来源（内存，重启清空） */
      getAudit: () => Promise<ClipAudit>
      regenerateToken: () => Promise<{ port: number | null; token: string | null }>
      /** I-10：scoped token 列表（不含明文/哈希） */
      listTokens: () => Promise<ScopedTokenSummary[]>
      /** I-10：创建 scoped token；明文只在返回值中出现一次 */
      createToken: (input: {
        name: string
        scopes: McpScopeName[]
        expiresInDays?: number | null
      }) => Promise<{ token: string; record: ScopedTokenSummary }>
      revokeToken: (id: string) => Promise<boolean>
    }
    onProcessing: (
      callback: (progress: {
        photoId: string
        status: 'done' | 'failed'
        done: number
        total: number
      }) => void
    ) => () => void
    /** 十五轮 A1：存量数据回填完成（渲染层刷新素材列表） */
    onBackfilled: (callback: () => void) => () => void
    selectFolder: () => Promise<string[]>
    selectEaglePack: () => Promise<string[]>
    selectFiles: () => Promise<string[]>
    /** 导入目录：镜像磁盘层级建夹（Eagle 口径），parentId = 挂载点（当前文件夹视图） */
    importFolderTree: (
      folderPath: string,
      parentId?: string | null,
      duplicatePolicy?: ImportDuplicatePolicy
    ) => Promise<ImportReport<Photo> & { folders: string[] }>
    /** M-02：导入 Eagle `.library` 目录或 `.eaglepack`；update 只回填元数据 */
    importEagle: (
      eaglePath: string,
      parentId?: string | null,
      conflict?: 'skip' | 'update'
    ) => Promise<{
      total: number
      imported: number
      updated: number
      skipped: number
      missing: number
      invalid: number
      foldersCreated: number
      tagsApplied: number
      annotations: number
    }>
    /** M-01：导出整库/选中素材为 eaglepack；返回 canceled 或写盘统计 */
    exportEagle: (opts?: { includeOriginals?: boolean; photoIds?: string[] }) => Promise<
      | { canceled: true }
      | {
          canceled: false
          path: string
          photos: number
          filesWritten: number
          bytes: number
          skippedMissing: number
        }
    >
    // —— §2.A 收集入口 ——
    importPaths: (
      filePaths: string[],
      parentId?: string | null,
      duplicatePolicy?: ImportDuplicatePolicy
    ) => Promise<ImportReport<Photo>>
    getClipboardFiles: () => Promise<string[]>
    /** ⌘V 粘贴内存位图（截图/网页图）直接入库 */
    importBlob: (payload: { mime?: string; base64: string }) => Promise<{
      ok: boolean
      error?: string
      photo?: Photo
    }>
    // —— §3 L4 / §2.B 固定入口 ——
    getUnsorted: () => Promise<Photo[]>
    getRecent: (limit?: number) => Promise<Photo[]>
    getRecentViewed: (limit?: number) => Promise<Photo[]>
    setLastViewed: (id: string) => Promise<void>
    getSidebarCounts: () => Promise<{
      all: number
      untagged: number
      recentViewed: number
    }>
    // —— §2.D 导出/打包（B-23 预设 + 交付清单） ——
    exportSelected: (
      photoIds: string[],
      opts?: {
        preset?: 'original' | 'web' | 'delivery' | 'gallery'
        layout?: 'flat' | 'folder'
        nameMode?: 'original' | 'sequence' | 'prefix-folder'
        /** 分享画廊的页面级限制（密码/过期/水印），不是文件加密 */
        share?: { password?: string; expiresAt?: number; watermark?: string }
      }
    ) => Promise<{
      ok: boolean
      exported: number
      failed: Array<{ id: string; fileName: string; reason: string }>
      dir?: string
      manifest?: string
      error?: string
    }>
    exportCsv: (photoIds: string[]) => Promise<{ ok: boolean; error?: string; count?: number }>
    /** M-04：导出元数据清单（CSV/JSON，全部或选中） */
    exportMetadata: (opts?: {
      format?: 'csv' | 'json'
      scope?: 'all' | 'selected'
      ids?: string[]
    }) => Promise<{ ok: boolean; count?: number; path?: string; error?: string }>
    /** M-04：导入元数据清单；只更新评分/收藏/描述/标签，不新建/不移动 */
    importMetadata: () => Promise<{
      ok: boolean
      canceled?: boolean
      error?: string
      strategy?: 'overwrite' | 'fill-empty'
      summary?: {
        total: number
        updated: number
        unmatched: number
        ambiguous: number
        invalid: number
        fieldErrors: number
        failed: Array<{ row: number; reason: string }>
      }
    }>
    copyText: (text: string) => Promise<boolean>
    /** B-24：Alt+拖动走系统原生文件拖拽；只接受库内已登记路径 */
    startDrag: (filePaths: string[]) => Promise<boolean>
    getClipboardText: () => Promise<string>
    /** ④-3：复制缩略图位图到剪贴板 */
    copyThumbToClipboard: (id: string) => Promise<boolean>
    /** ④-3：复制原文件 Base64（5MB 上限） */
    copyBase64: (id: string) => Promise<{ ok: boolean; error?: string }>
    /** 右键「反向图搜」（Eagle find>reverse 口径）：位图复制进系统剪贴板并打开引擎页 */
    reverseImageSearch: (payload: {
      id: string
      engineId: string
    }) => Promise<{ ok: boolean; error?: string; engine?: string }>
    openWithDefault: (filePath: string) => Promise<boolean>
    duplicate: (id: string) => Promise<Photo>
    replaceFile: (id: string) => Promise<{ ok: boolean; error?: string; photo?: Photo }>
    setPinned: (id: string, pinned: boolean) => Promise<Photo | undefined>
    exportFolder: (folderId: string) => Promise<number>
    setFolderPassword: (folderId: string, password: string, oldPassword?: string) => Promise<void>
    removeFolderPassword: (folderId: string, password: string) => Promise<boolean>
    verifyFolderPassword: (folderId: string, password: string) => Promise<boolean>
    folderHasPassword: (folderId: string) => Promise<boolean>
    setFolderCover: (folderId: string, photoId: string | null) => Promise<void>
    setFolderViewSettings: (
      folderId: string,
      settings: { layout: string | null; sort: string | null; display: string | null }
    ) => Promise<void>
    /** 十五轮 D19：文件夹颜色（null=恢复自动色） */
    setFolderColor: (folderId: string, hex: string | null) => Promise<void>
    setFolderDescription: (folderId: string, description: string) => Promise<void>
  }
  // G1：图像向量档
  vectors: {
    status: () => Promise<VectorStatus>
    download: () => Promise<{ ok: boolean; error?: string }>
    indexAll: (rebuild?: boolean) => Promise<{ ok: boolean; error?: string }>
    cancelIndex: () => Promise<boolean>
    clearVectors: () => Promise<{ removed: number }>
    removeModel: () => Promise<boolean>
    similar: (photoId: string, topK?: number) => Promise<Array<{ photo: Photo; score: number }>>
    /** 文搜图（G1 语义档）：只回余弦过实测阈值的素材 */
    search: (query: string, topK?: number) => Promise<Array<{ photo: Photo; score: number }>>
    /** 以图搜库内（外部图 → 本地图像向量档）；模型未就绪或路径不合法时返回空 */
    similarByImage: (
      filePath: string,
      topK?: number
    ) => Promise<Array<{ photo: Photo; score: number }>>
  }
  // P1 图片就地编辑
  edit: {
    canEdit: (photoId: string) => Promise<{ ok: boolean; reason?: string }>
    rotate: (photoId: string, degrees: number) => Promise<{ ok: boolean; error?: string }>
    flip: (
      photoId: string,
      axis: 'horizontal' | 'vertical'
    ) => Promise<{ ok: boolean; error?: string }>
  }
  // P1 标注 comments[]（形状与校验单源在 @shared/annotations）
  annotations: {
    list: (photoId: string) => Promise<PhotoAnnotation[]>
    create: (photoId: string, input: AnnotationInput) => Promise<AnnotationWriteResult>
    update: (id: string, photoId: string, input: AnnotationInput) => Promise<AnnotationWriteResult>
    remove: (id: string, photoId: string) => Promise<AnnotationWriteResult>
    /** M3 · 批量计数（卡片角标用）：回 { photoId: 条数 }，无标注的 id 不在记录里 */
    count: (photoIds: string[]) => Promise<Record<string, number>>
  }
  // P1：音频波形 + BPM（400 B 一条，不随列表下发，打开预览时按 id 单独取）
  audio: {
    waveform: (photoId: string) => Promise<{
      peaks: number[] | null
      durationMs: number
      bpm: number | null
    } | null>
    /** D-14：本地 Whisper 是否可用；不可用时 UI 给安装提示，不上传音频 */
    transcriber: () => Promise<{
      available: boolean
      bin: string | null
      model: string
      hint: string
    }>
    transcript: (photoId: string) => Promise<TranscriptResult | null>
    transcribe: (photoId: string) => Promise<TranscriptResult>
  }
  // P1：视频同目录字幕（主进程只认 photoId，路径由它自己从库里取）
  video: {
    subtitles: (
      photoId: string
    ) => Promise<Array<{ label: string; srclang?: string; vtt: string; isDefault: boolean }>>
    /** D-15：已缓存镜头；thumbDataUrl 可直接喂 <img> */
    getShots: (photoId: string) => Promise<VideoShot[]>
    detectShots: (
      photoId: string
    ) => Promise<{ ok: true; shots: VideoShot[] } | { ok: false; error: string }>
  }
  // 搜索链：中文分词
  search: {
    segmentWords: (query: string) => Promise<string[]>
    segmentStatus: () => Promise<{ active: boolean; engine: string; error: string }>
  }
  // 通知相关 API
  notification: {
    // 通用通知
    show: (
      type: string,
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 番茄钟通知
    pomodoro: (
      type: 'start' | 'break' | 'complete' | 'pause' | 'remind',
      message?: string
    ) => Promise<number>
    // 屏幕录制通知
    recording: (type: 'start' | 'stop' | 'error', message?: string) => Promise<number>
    // 信息通知
    info: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 成功通知
    success: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 警告通知
    warning: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 错误通知
    error: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 关闭通知
    close: (id: number) => Promise<void>
    // 关闭所有通知
    closeAll: () => Promise<void>
    /** 订阅通知点击/关闭事件（BUGS.md B10）；返回取消订阅函数 */
    onEvent: (cb: (e: { id: number; kind: 'click' | 'close' }) => void) => () => void
  }
  // ── 截图：主流程 API ──
  screenshot: {
    save: (req: {
      dataUrl: string
      displayId: number
      region: { x: number; y: number; width: number; height: number }
      actions: { library: boolean; clipboard: boolean; file: boolean; pin: boolean }
    }) => Promise<{
      ok: boolean
      error?: string
      filePath?: string
      photoId?: string
      pinId?: string
    }>
    getSettings: () => Promise<{
      shortcutEnabled: boolean
      format: 'png' | 'jpg'
      quality: number
      saveDir: string
      autoTag: boolean
    }>
    setSettings: (
      patch: Partial<{
        shortcutEnabled: boolean
        format: 'png' | 'jpg'
        quality: number
        saveDir: string
        autoTag: boolean
      }>
    ) => Promise<{
      shortcutEnabled: boolean
      format: 'png' | 'jpg'
      quality: number
      saveDir: string
      autoTag: boolean
    }>
    closePin: (id: string) => Promise<{ ok: boolean }>
    dragPin: (dx: number, dy: number) => Promise<{ ok: boolean }>
    getPinPayload: (id: string) => Promise<{
      ok: boolean
      dataUrl?: string
      width?: number
      height?: number
    }>
    /** 截图入库后主窗口刷新（返回取消订阅函数） */
    onImported: (cb: (p: { photoId: string; filePath?: string }) => void) => () => void
  }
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

declare global {
  interface Window {
    api: API
  }
}
