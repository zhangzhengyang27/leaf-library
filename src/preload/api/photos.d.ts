import type { SmartAlbumRules } from '@shared/smartAlbumRules'
import type {
  BookmarkBatchItem,
  McpScopeName,
  ScopedTokenSummary,
  PhotoPage,
  Photo,
  SmartAlbum,
  PhotoFolder
} from '../types'
import type { ClipAudit } from '@shared/types'
import type { FolderDeleteImpact } from '@shared/types'
import type { FolderDeleteResult } from '@shared/types'
import type { ImportDuplicatePolicy } from '@shared/importTypes'
import type { ImportReport } from '@shared/importTypes'
import type { TouchIdSetResult, TouchIdStatus, TouchIdUnlockResult } from '@shared/touchId'

export interface PhotosAPI {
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
    /** 浏览器扩展收藏图片入库后主窗口收到通知（返回取消订阅函数） */
    onExtensionImported: (cb: (payload: { id: string }) => void) => () => void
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
    lockTouchIdStatus: () => Promise<TouchIdStatus>
    lockTouchIdSetEnabled: (enabled: boolean) => Promise<TouchIdSetResult>
    lockTouchIdUnlock: () => Promise<TouchIdUnlockResult>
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
}
