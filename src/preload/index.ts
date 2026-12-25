import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { API } from './index.d'

// 类型契约见 ./index.d.ts 的 API 接口（渲染层 window.api 的同一份形状）
const api: API = {
  // 二十四轮：Electron 32+ 移除 File.path，拖拽导入需经 webUtils 换取磁盘路径
  getPathForFile: (file) => webUtils.getPathForFile(file),
  // 壁纸：主进程按屏适配后设置（wallpaper.ts），返回结果与适配口径供 toast 反馈
  setWallpaper: (filePath, screen, options) =>
    ipcRenderer.invoke('wallpaper:set', filePath, screen, options),
  // 壁纸适配预检：各屏的匹配判定，供菜单说明「会裁掉多少」
  assessWallpaper: (filePath) => ipcRenderer.invoke('wallpaper:assess', filePath),
  // 新窗口打开（右键「新窗口打开」；主进程 createAppWindow 以 boot-view 参数启动）
  createNewWindow: (route) => ipcRenderer.invoke('create-new-window', route),
  // 色彩管理（未管理 / sRGB / Display P3；切换后重启生效）
  display: {
    getColorProfile: () => ipcRenderer.invoke('display:getColorProfile'),
    setColorProfile: (profile) => ipcRenderer.invoke('display:setColorProfile', profile),
    restart: () => ipcRenderer.invoke('display:restart'),
    onColorProfileChanged: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
        cb(state)
      ipcRenderer.on('display:colorProfileChanged', listener)
      return () => ipcRenderer.removeListener('display:colorProfileChanged', listener)
    }
  },
  // 网络代理（应用级）
  proxy: {
    getSettings: () => ipcRenderer.invoke('preferences:getProxySettings'),
    setSettings: (settings) => ipcRenderer.invoke('preferences:setProxySettings', settings)
  },
  // 内置 mini 浏览器（独立小窗 + 远端页面 WebContentsView）
  miniBrowser: {
    open: (url) => ipcRenderer.invoke('miniBrowser:open', url),
    navigate: (url) => ipcRenderer.invoke('miniBrowser:navigate', url),
    back: () => ipcRenderer.invoke('miniBrowser:back'),
    forward: () => ipcRenderer.invoke('miniBrowser:forward'),
    reload: () => ipcRenderer.invoke('miniBrowser:reload'),
    stop: () => ipcRenderer.invoke('miniBrowser:stop'),
    getState: () => ipcRenderer.invoke('miniBrowser:getState'),
    bookmarkCurrent: () => ipcRenderer.invoke('miniBrowser:bookmarkCurrent'),
    openExternal: (url) => ipcRenderer.invoke('miniBrowser:openExternal', url),
    onState: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
        cb(state)
      ipcRenderer.on('miniBrowser:state', listener)
      return () => ipcRenderer.removeListener('miniBrowser:state', listener)
    },
    onActionResult: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, result: Parameters<typeof cb>[0]): void =>
        cb(result)
      ipcRenderer.on('miniBrowser:actionResult', listener)
      return () => ipcRenderer.removeListener('miniBrowser:actionResult', listener)
    },
    onImported: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, p: Parameters<typeof cb>[0]): void => cb(p)
      ipcRenderer.on('miniBrowser:imported', listener)
      return () => ipcRenderer.removeListener('miniBrowser:imported', listener)
    }
  },
  // F-14：双屏演示者视图（状态单向推、命令白名单回传）
  presenter: {
    open: (state) => ipcRenderer.invoke('presenter:open', state),
    update: (state) => ipcRenderer.invoke('presenter:update', state),
    getState: () => ipcRenderer.invoke('presenter:getState'),
    close: () => ipcRenderer.invoke('presenter:close'),
    command: (cmd) => ipcRenderer.send('presenter:command', cmd),
    onState: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
        cb(state)
      ipcRenderer.on('presenter:state', listener)
      return () => ipcRenderer.removeListener('presenter:state', listener)
    },
    onCommand: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, cmd: Parameters<typeof cb>[0]): void =>
        cb(cmd)
      ipcRenderer.on('presenter:command', listener)
      return () => ipcRenderer.removeListener('presenter:command', listener)
    },
    onClosed: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on('presenter:closed', listener)
      return () => ipcRenderer.removeListener('presenter:closed', listener)
    }
  },
  // G-08：统一任务中心
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    cancel: (id) => ipcRenderer.invoke('tasks:cancel', id),
    setPaused: (id, paused) => ipcRenderer.invoke('tasks:setPaused', id, paused)
  },
  // D-013 多资源库
  libraries: {
    list: () => ipcRenderer.invoke('libraries:list'),
    create: (name) => ipcRenderer.invoke('libraries:create', name),
    rename: (id, name) => ipcRenderer.invoke('libraries:rename', id, name),
    unregister: (id) => ipcRenderer.invoke('libraries:unregister', id),
    switchTo: (id) => ipcRenderer.invoke('libraries:switch', id),
    mergePreview: (sourceId) => ipcRenderer.invoke('libraries:mergePreview', sourceId),
    mergeFrom: (sourceId) => ipcRenderer.invoke('libraries:mergeFrom', sourceId),
    cancelMerge: () => ipcRenderer.invoke('libraries:cancelMerge'),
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
    ) => {
      const listener = (
        _e: Electron.IpcRendererEvent,
        payload: {
          phase: 'tags' | 'photos' | 'done'
          current: number
          total: number
          photosAdded: number
          photosSkipped: number
          tagsAdded: number
          cancelled?: boolean
          error?: string
        }
      ): void => cb(payload)
      ipcRenderer.on('libraries:mergeProgress', listener)
      return () => ipcRenderer.removeListener('libraries:mergeProgress', listener)
    },
    moveTo: (targetLibraryId, photoIds) =>
      ipcRenderer.invoke('libraries:moveTo', targetLibraryId, photoIds),
    pickMigrationTarget: () => ipcRenderer.invoke('libraries:pickMigrationTarget'),
    migrateTo: (parentDir, name) => ipcRenderer.invoke('libraries:migrateTo', parentDir, name),
    onMigrationProgress: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, p: Parameters<typeof cb>[0]): void => cb(p)
      ipcRenderer.on('libraries:migrationProgress', listener)
      return () => ipcRenderer.removeListener('libraries:migrationProgress', listener)
    }
  },
  // A-05/A-06 库体检与存储分析（只读聚合）
  libraryHealth: {
    getReport: () => ipcRenderer.invoke('libraryHealth:getReport'),
    checkDb: () => ipcRenderer.invoke('libraryHealth:checkDb'),
    optimizeDb: () => ipcRenderer.invoke('libraryHealth:optimizeDb'),
    getAutoCheck: () => ipcRenderer.invoke('libraryHealth:getAutoCheck'),
    runAutoCheck: () => ipcRenderer.invoke('libraryHealth:runAutoCheck'),
    vacuumDb: () => ipcRenderer.invoke('libraryHealth:vacuumDb'),
    pruneThumbs: (opts) => ipcRenderer.invoke('libraryHealth:pruneThumbs', opts),
    getThumbCacheConfig: () => ipcRenderer.invoke('libraryHealth:getThumbCacheConfig'),
    setThumbCacheLimit: (mb) => ipcRenderer.invoke('libraryHealth:setThumbCacheLimit', mb),
    rebuildThumbs: (limit) => ipcRenderer.invoke('libraryHealth:rebuildThumbs', limit)
  },
  // 阶段 5.1 插件系统（沙箱 iframe + postMessage 桥，仅读取插件元数据与资源）
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    getExtraDir: () => ipcRenderer.invoke('plugins:getExtraDir'),
    setExtraDir: (dir) => ipcRenderer.invoke('plugins:setExtraDir', dir),
    pickExtraDir: () => ipcRenderer.invoke('plugins:pickExtraDir'),
    readAsset: (pluginId, relativePath) =>
      ipcRenderer.invoke('plugins:readAsset', pluginId, relativePath),
    listBuiltin: () => ipcRenderer.invoke('plugins:listBuiltin'),
    installBuiltin: (id) => ipcRenderer.invoke('plugins:installBuiltin', id),
    // 插件中心（D-025）：启停 / 卸载 / 导入 / 全量视图
    setEnabled: (id, enabled) =>
      ipcRenderer.invoke('plugins:setEnabled', String(id ?? ''), enabled === true),
    uninstall: (id) => ipcRenderer.invoke('plugins:uninstall', String(id ?? '')),
    importPlugin: (zipPath, expectedSha256, allowUntrusted) =>
      ipcRenderer.invoke(
        'plugins:importPlugin',
        String(zipPath ?? ''),
        expectedSha256,
        allowUntrusted === true
      ),
    listAll: () => ipcRenderer.invoke('plugins:listAll'),
    pickPluginZip: () => ipcRenderer.invoke('plugins:pickPluginZip'),
    inspectPlugin: (zipPath) => ipcRenderer.invoke('plugins:inspectPlugin', String(zipPath ?? '')),
    audit: (pluginId, method, allowed, detail) =>
      ipcRenderer.invoke('plugins:audit', pluginId, method, allowed === true, detail),
    downloadPlugin: (url, expectedSha256) =>
      ipcRenderer.invoke('plugins:downloadPlugin', String(url ?? ''), expectedSha256),
    fetchRegistry: (url) => ipcRenderer.invoke('plugins:fetchRegistry', String(url ?? ''))
  },
  // 阶段 4.4 监控文件夹自动导入
  storage: {
    scanMissing: () => ipcRenderer.invoke('storage:scanMissing'),
    relinkPhoto: (id) => ipcRenderer.invoke('storage:relinkPhoto', id),
    relinkMissingFromFolder: () => ipcRenderer.invoke('storage:relinkMissingFromFolder'),
    moveMissingToTrash: () => ipcRenderer.invoke('storage:moveMissingToTrash'),
    migrateIntoLibrary: (dryRun) => ipcRenderer.invoke('storage:migrateIntoLibrary', dryRun),
    repairMovedLibrary: (oldRoot, dryRun) =>
      ipcRenderer.invoke('storage:repairMovedLibrary', oldRoot, dryRun)
  },
  backup: {
    getConfig: () => ipcRenderer.invoke('backup:getConfig'),
    setConfig: (patch) => ipcRenderer.invoke('backup:setConfig', patch),
    runNow: () => ipcRenderer.invoke('backup:runNow'),
    openDir: () => ipcRenderer.invoke('backup:openDir'),
    exportDb: () => ipcRenderer.invoke('backup:exportDb'),
    importDb: () => ipcRenderer.invoke('backup:importDb'),
    factoryReset: () => ipcRenderer.invoke('backup:factoryReset'),
    estimateSnapshot: () => ipcRenderer.invoke('backup:estimateSnapshot'),
    createSnapshot: () => ipcRenderer.invoke('backup:createSnapshot'),
    restoreSnapshot: () => ipcRenderer.invoke('backup:restoreSnapshot')
  },
  clipboardWatch: {
    getEnabled: () => ipcRenderer.invoke('clipboardWatch:getEnabled'),
    setEnabled: (on) => ipcRenderer.invoke('clipboardWatch:setEnabled', on),
    getState: () => ipcRenderer.invoke('clipboardWatch:getState'),
    setPaused: (paused) => ipcRenderer.invoke('clipboardWatch:setPaused', paused),
    getExcludedApps: () => ipcRenderer.invoke('clipboardWatch:getExcludedApps'),
    setExcludedApps: (raw) => ipcRenderer.invoke('clipboardWatch:setExcludedApps', raw)
  },
  watchedFolders: {
    list: () => ipcRenderer.invoke('watched:list'),
    add: (folder) => ipcRenderer.invoke('watched:add', folder),
    remove: (folder) => ipcRenderer.invoke('watched:remove', folder),
    setEnabled: (on) => ipcRenderer.invoke('watched:setEnabled', on)
  },
  // 番茄钟相关 API
  tag: {
    getTags: () => ipcRenderer.invoke('tag:getTags'),
    getTagById: (id) => ipcRenderer.invoke('tag:getTagById', id),
    addTag: (name, opts) => ipcRenderer.invoke('tag:addTag', name, opts),
    updateTag: (id, updates) => ipcRenderer.invoke('tag:updateTag', id, updates),
    deleteTag: (id, opts) => ipcRenderer.invoke('tag:deleteTag', id, opts),
    mergeTags: (ids, name) => ipcRenderer.invoke('tag:mergeTags', ids, name),
    getTagsByIds: (ids) => ipcRenderer.invoke('tag:getTagsByIds', ids),
    // 028（Eagle 标签管理复刻）：常用标签 / 群组排序 / 解散群组
    setTagsStarred: (ids, starred) => ipcRenderer.invoke('tag:setTagsStarred', ids, starred),
    setGroupsOrder: (orderedIds) => ipcRenderer.invoke('tag:setGroupsOrder', orderedIds),
    dissolveGroup: (groupId) => ipcRenderer.invoke('tag:dissolveGroup', groupId)
  },
  // 偏好设置 API
  preferences: {
    getEditorSettings: () => ipcRenderer.invoke('preferences:getEditorSettings'),
    updateEditorSettings: (updates) =>
      ipcRenderer.invoke('preferences:updateEditorSettings', updates),
    getTheme: () => ipcRenderer.invoke('preferences:getTheme'),
    setTheme: (theme) => ipcRenderer.invoke('preferences:setTheme', theme),
    // B4 修复：订阅主进程的主题广播（多窗口主题同步）
    onThemeChanged: (cb): (() => void) => {
      const listener = (_e, t): void => cb(t)
      ipcRenderer.on('theme:changed', listener)
      return () => ipcRenderer.removeListener('theme:changed', listener)
    },
    getPreferences: () => ipcRenderer.invoke('preferences:getPreferences'),
    // onboarding 状态（首次启动引导）
    isOnboardingCompleted: () => ipcRenderer.invoke('preferences:isOnboardingCompleted'),
    setOnboardingCompleted: () => ipcRenderer.invoke('preferences:setOnboardingCompleted'),
    resetOnboarding: () => ipcRenderer.invoke('preferences:resetOnboarding'),
    // 用户选的常用模块（onboarding 步骤 3 写入）
    getFavoriteModules: () => ipcRenderer.invoke('preferences:getFavoriteModules'),
    setFavoriteModules: (ids) => ipcRenderer.invoke('preferences:setFavoriteModules', ids),
    getMetadataKeywordsAsTags: () => ipcRenderer.invoke('preferences:getMetadataKeywordsAsTags'),
    setMetadataKeywordsAsTags: (enabled) =>
      ipcRenderer.invoke('preferences:setMetadataKeywordsAsTags', enabled)
  },
  // G-02：应用内快捷键配置（菜单动作 + 模块直达）
  shortcuts: {
    getConfig: () => ipcRenderer.invoke('shortcuts:getConfig'),
    setConfig: (map) => ipcRenderer.invoke('shortcuts:setConfig', map),
    resetConfig: () => ipcRenderer.invoke('shortcuts:resetConfig'),
    exportConfig: () => ipcRenderer.invoke('shortcuts:exportConfig'),
    importConfig: () => ipcRenderer.invoke('shortcuts:importConfig'),
    onChanged: (cb): (() => void) => {
      const listener = (): void => cb()
      ipcRenderer.on('shortcuts:changed', listener)
      return () => ipcRenderer.removeListener('shortcuts:changed', listener)
    }
  },
  // 使用统计（最近使用 + 收藏）
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    getStatus: () => ipcRenderer.invoke('update:getStatus'),
    getCurrentVersion: () => ipcRenderer.invoke('update:getCurrentVersion'),
    getChannel: () => ipcRenderer.invoke('update:getChannel'),
    setChannel: (channel) => ipcRenderer.invoke('update:setChannel', channel),
    onEvent: (cb): (() => void) => {
      const listener = (_e, payload): void => cb(payload)
      ipcRenderer.on('update:event', listener)
      return () => ipcRenderer.removeListener('update:event', listener)
    }
  },
  // System info (userData path, legacy archive dir)
  system: {
    info: () => ipcRenderer.invoke('system:info'),
    getPerfStats: () => ipcRenderer.invoke('system:getPerfStats'),
    ffmpegInfo: () => ipcRenderer.invoke('system:ffmpegInfo'),
    getExtensionDir: () => ipcRenderer.invoke('system:getExtensionDir'),
    openPath: (p) => ipcRenderer.invoke('system:openPath', p),
    openExternal: (url) => ipcRenderer.invoke('system:openExternal', url),
    /** 拉起 macOS 分享面板（NSSharingServicePicker）；面板不可用返回 false */
    shareFiles: (paths) => ipcRenderer.invoke('system:shareFiles', paths),
    pickApp: () => ipcRenderer.invoke('system:pickApp'),
    openWith: (filePath, appPath) => ipcRenderer.invoke('system:openWith', filePath, appPath),
    listFileManagers: () => ipcRenderer.invoke('system:listFileManagers'),
    revealInApp: (filePath, appPath) => ipcRenderer.invoke('system:revealInApp', filePath, appPath)
  },
  // 日志 / 反馈
  log: {
    preview: () => ipcRenderer.invoke('log:preview'),
    export: (options) => ipcRenderer.invoke('log:export', options),
    exportDiagnostics: () => ipcRenderer.invoke('log:exportDiagnostics'),
    getCrashReporting: () => ipcRenderer.invoke('log:getCrashReporting'),
    setCrashReporting: (enabled) => ipcRenderer.invoke('log:setCrashReporting', enabled),
    listCrashes: () => ipcRenderer.invoke('log:listCrashes'),
    openCrashDir: () => ipcRenderer.invoke('log:openCrashDir'),
    getMode: () => ipcRenderer.invoke('log:getMode'),
    setMode: (mode) => ipcRenderer.invoke('log:setMode', mode),
    renderer: (payload) => ipcRenderer.invoke('log:renderer', payload)
  },
  // 主进程菜单 / dock / tray 跳转订阅
  // leaf:// 深链：主进程 push（热启动）+ 起来后主动 take（冷启动时 push 没人听）
  onAppDeepLink: (cb): (() => void) => {
    const l = (_e, payload): void => cb(payload)
    ipcRenderer.on('app:deepLink', l)
    return () => ipcRenderer.removeListener('app:deepLink', l)
  },
  takeAppDeepLink: () => ipcRenderer.invoke('app:takeDeepLink'),
  // K-05：文件关联（用 Leaf 打开）热启动 push + 冷启动 take
  onAppOpenFiles: (cb): (() => void) => {
    const l = (_e, paths): void => cb(paths)
    ipcRenderer.on('app:openFiles', l)
    return () => ipcRenderer.removeListener('app:openFiles', l)
  },
  takeAppOpenFiles: () => ipcRenderer.invoke('app:takeOpenFiles'),
  // G-14：可配置全局快捷键
  getGlobalShortcuts: () => ipcRenderer.invoke('app:getGlobalShortcuts'),
  setGlobalShortcuts: (config) => ipcRenderer.invoke('app:setGlobalShortcuts', config),
  onAppOpenCommandPalette: (cb): (() => void) => {
    const l = (): void => cb()
    ipcRenderer.on('app:openCommandPalette', l)
    return () => ipcRenderer.removeListener('app:openCommandPalette', l)
  },
  onAppOpenSettings: (cb): (() => void) => {
    const l = (): void => cb()
    ipcRenderer.on('app:openSettings', l)
    return () => ipcRenderer.removeListener('app:openSettings', l)
  },
  onAppOpenAbout: (cb): (() => void) => {
    const l = (): void => cb()
    ipcRenderer.on('app:openAbout', l)
    return () => ipcRenderer.removeListener('app:openAbout', l)
  },
  onAppOpenHelp: (cb): (() => void) => {
    const l = (): void => cb()
    ipcRenderer.on('app:openHelp', l)
    return () => ipcRenderer.removeListener('app:openHelp', l)
  },
  // D-012 原生菜单动作（appMenu.ts → 渲染层执行）；
  // synthesize-shortcut：编辑菜单项要求渲染层合成快捷键（见 appMenu.editWithSynth）
  onAppMenuAction: (cb): (() => void) => {
    const l = (_e, payload): void => cb(payload)
    ipcRenderer.on('app:menu-action', l)
    return () => ipcRenderer.removeListener('app:menu-action', l)
  },
  // 平台特性
  platform: {
    setDockBadge: (text) => ipcRenderer.invoke('platform:setDockBadge', text),
    setProgressBar: (fraction) => ipcRenderer.invoke('platform:setProgressBar', fraction),
    requestUserAttention: (level = 'informational') =>
      ipcRenderer.invoke('platform:requestUserAttention', level)
  },
  // 数据迁移中心
  // DeepSeek 文本模型（D-017）+ 视觉打标（M3）：Key 只写不读，图片由主进程按 photoId 反查缩略图
  ai: {
    config: () => ipcRenderer.invoke('ai:config'),
    textConfig: () => ipcRenderer.invoke('ai:textConfig'),
    providers: () => ipcRenderer.invoke('ai:providers'),
    setTextConfig: (cfg) => ipcRenderer.invoke('ai:setTextConfig', cfg),
    setKey: (key, provider) => ipcRenderer.invoke('ai:setKey', key, provider),
    clearKey: (provider) => ipcRenderer.invoke('ai:clearKey', provider),
    test: () => ipcRenderer.invoke('ai:test'),
    setVisionConfig: (cfg) => ipcRenderer.invoke('ai:setVisionConfig', cfg),
    setAutoVision: (enabled) => ipcRenderer.invoke('ai:setAutoVision', enabled),
    usage: () => ipcRenderer.invoke('ai:usage'),
    pricing: () => ipcRenderer.invoke('ai:pricing'),
    setPricing: (pricing) => ipcRenderer.invoke('ai:setPricing', pricing),
    clearUsage: () => ipcRenderer.invoke('ai:clearUsage'),
    budget: () => ipcRenderer.invoke('ai:budget'),
    setBudget: (value) => ipcRenderer.invoke('ai:setBudget', value),
    localOnly: () => ipcRenderer.invoke('ai:localOnly'),
    setLocalOnly: (enabled) => ipcRenderer.invoke('ai:setLocalOnly', enabled),
    probeLocalModels: () => ipcRenderer.invoke('ai:probeLocalModels'),
    pullLocalModel: (model) => ipcRenderer.invoke('ai:pullLocalModel', model),
    testVision: () => ipcRenderer.invoke('ai:testVision'),
    getDescriptionPolicy: () => ipcRenderer.invoke('ai:getDescriptionPolicy'),
    setDescriptionPolicy: (policy) => ipcRenderer.invoke('ai:setDescriptionPolicy', policy),
    getTagPolicy: () => ipcRenderer.invoke('ai:getTagPolicy'),
    setTagPolicy: (policy) => ipcRenderer.invoke('ai:setTagPolicy', policy),
    batchMeta: (ids) => ipcRenderer.invoke('ai:batchMeta', ids),
    batchField: (ids, field) => ipcRenderer.invoke('ai:batchField', ids, field),
    batchClassify: (ids) => ipcRenderer.invoke('ai:batchClassify', ids),
    batchVision: (ids) => ipcRenderer.invoke('ai:batchVision', ids),
    previewMeta: (ids, mode) => ipcRenderer.invoke('ai:previewMeta', ids, mode),
    batchUndoInfo: () => ipcRenderer.invoke('ai:batchUndoInfo'),
    undoBatchMeta: () => ipcRenderer.invoke('ai:undoBatchMeta'),
    batchState: () => ipcRenderer.invoke('ai:batchState'),
    pauseBatch: () => ipcRenderer.invoke('ai:pauseBatch'),
    resumeBatch: () => ipcRenderer.invoke('ai:resumeBatch'),
    cancelBatch: () => ipcRenderer.invoke('ai:cancelBatch'),
    onBatch: (callback): (() => void) => {
      const listener = (_e, p): void => callback(p)
      ipcRenderer.on('ai:batch', listener)
      return () => ipcRenderer.removeListener('ai:batch', listener)
    },
    tagStructure: () => ipcRenderer.invoke('ai:tagStructure'),
    renamePattern: (instruction, samples) =>
      ipcRenderer.invoke('ai:renamePattern', instruction, samples),
    suggestMeta: (photoId) => ipcRenderer.invoke('ai:suggestMeta', photoId)
  },
  photos: {
    getAll: () => ipcRenderer.invoke('photos:getAll'),
    getByDateSection: () => ipcRenderer.invoke('photos:getByDateSection'),
    getDateSections: () => ipcRenderer.invoke('photos:getDateSections'),
    add: (filePath, metadata) => ipcRenderer.invoke('photos:add', filePath, metadata),
    addMultiple: (filePaths, metadataMap, duplicatePolicy) =>
      ipcRenderer.invoke('photos:addMultiple', filePaths, metadataMap, duplicatePolicy),
    getById: (id) => ipcRenderer.invoke('photos:getById', id),
    getByPath: (filePath) => ipcRenderer.invoke('photos:getByPath', filePath),
    update: (id, updates) => ipcRenderer.invoke('photos:update', id, updates),
    delete: (id) => ipcRenderer.invoke('photos:delete', id),
    deleteMultiple: (ids) => ipcRenderer.invoke('photos:deleteMultiple', ids),
    /** 浏览器扩展经本地采集服务收藏图片入库后通知主窗口（播放音效 + 刷新素材池） */
    onExtensionImported: (cb): (() => void) => {
      const listener = (_e, p): void => cb(p)
      ipcRenderer.on('photos:extension-imported', listener)
      return () => ipcRenderer.removeListener('photos:extension-imported', listener)
    },
    search: (query, alias) => ipcRenderer.invoke('photos:search', query, alias),
    filterByTags: (tags) => ipcRenderer.invoke('photos:filterByTags', tags),
    getFavorites: () => ipcRenderer.invoke('photos:getFavorites'),
    toggleFavorite: (id) => ipcRenderer.invoke('photos:toggleFavorite', id),
    addTag: (id, tag) => ipcRenderer.invoke('photos:addTag', id, tag),
    removeTag: (id, tag) => ipcRenderer.invoke('photos:removeTag', id, tag),
    addTagToMultiple: (ids, tag) => ipcRenderer.invoke('photos:addTagToMultiple', ids, tag),
    removeTagFromMultiple: (ids, tag) =>
      ipcRenderer.invoke('photos:removeTagFromMultiple', ids, tag),
    getAllTags: () => ipcRenderer.invoke('photos:getAllTags'),
    getCount: () => ipcRenderer.invoke('photos:getCount'),
    getStats: () => ipcRenderer.invoke('photos:getStats'),
    clearAll: (expectedTotal) => ipcRenderer.invoke('photos:clearAll', expectedTotal),
    setRating: (id, rating) => ipcRenderer.invoke('photos:setRating', id, rating),
    setDescription: (id, description) =>
      ipcRenderer.invoke('photos:setDescription', id, description),
    updatePhotos: (ids, updates) => ipcRenderer.invoke('photos:updatePhotos', ids, updates),
    getRecycleBin: () => ipcRenderer.invoke('photos:getRecycleBin'),
    // 分页化阶段 1（docs/PAGINATION_DESIGN.md）：语义参数进、Page 出，
    // where/params 由主进程构造
    getPage: (req) => ipcRenderer.invoke('photos:getPage', req),
    restoreMultiple: (ids) => ipcRenderer.invoke('photos:restoreMultiple', ids),
    clearRecycleBin: () => ipcRenderer.invoke('photos:clearRecycleBin'),
    purgeOldTrash: (days) => ipcRenderer.invoke('photos:purgeOldTrash', days),
    listSmartAlbums: () => ipcRenderer.invoke('photos:listSmartAlbums'),
    smartAlbumCounts: (ids) => ipcRenderer.invoke('photos:smartAlbumCounts', ids),
    // M4 嵌套智能夹：create 带 parent（null = 根级）；moveSmartAlbum 供侧栏右键移动
    createSmartAlbum: (name, rules, parentId) =>
      ipcRenderer.invoke('photos:createSmartAlbum', name, rules, parentId),
    updateSmartAlbum: (id, updates) => ipcRenderer.invoke('photos:updateSmartAlbum', id, updates),
    moveSmartAlbum: (id, parentId) => ipcRenderer.invoke('photos:moveSmartAlbum', id, parentId),
    deleteSmartAlbum: (id) => ipcRenderer.invoke('photos:deleteSmartAlbum', id),
    getSmartAlbumPhotos: (id) => ipcRenderer.invoke('photos:getSmartAlbumPhotos', id),
    queryPhotosByRules: (rules, scope) =>
      ipcRenderer.invoke('photos:queryPhotosByRules', rules, scope),
    findSimilar: (photoId, threshold) =>
      ipcRenderer.invoke('photos:findSimilar', photoId, threshold),
    getDuplicateGroups: (threshold, opts) =>
      ipcRenderer.invoke('photos:getDuplicateGroups', threshold, opts),
    listPhotoFolders: () => ipcRenderer.invoke('photos:listPhotoFolders'),
    createPhotoFolder: (name, parentId) =>
      ipcRenderer.invoke('photos:createPhotoFolder', name, parentId),
    renamePhotoFolder: (id, name) => ipcRenderer.invoke('photos:renamePhotoFolder', id, name),
    deletePhotoFolder: (id, deleteImages) =>
      ipcRenderer.invoke('photos:deletePhotoFolder', id, deleteImages),
    getFolderDeleteImpact: (id) => ipcRenderer.invoke('photos:getFolderDeleteImpact', id),
    restorePhotoFolder: (undoToken) => ipcRenderer.invoke('photos:restorePhotoFolder', undoToken),
    // 二十四轮（Eagle 移动文件夹/文件夹图标/设置自动标签）
    movePhotoFolder: (id, parentId) => ipcRenderer.invoke('photos:movePhotoFolder', id, parentId),
    setFolderIcon: (id, icon) => ipcRenderer.invoke('photos:setFolderIcon', id, icon),
    getFolderAutoTags: (id) => ipcRenderer.invoke('photos:getFolderAutoTags', id),
    setFolderAutoTags: (id, tags) => ipcRenderer.invoke('photos:setFolderAutoTags', id, tags),
    // F10：自由网格摆放
    getFreeformPositions: (folderId) => ipcRenderer.invoke('photos:getFreeformPositions', folderId),
    setFreeformPositions: (folderId, items) =>
      ipcRenderer.invoke('photos:setFreeformPositions', folderId, items),
    assignPhotosToFolder: (folderId, photoIds) =>
      ipcRenderer.invoke('photos:assignPhotosToFolder', folderId, photoIds),
    getFolderPhotos: (folderId) => ipcRenderer.invoke('photos:getFolderPhotos', folderId),
    renamePhotos: (items) => ipcRenderer.invoke('photos:renamePhotos', items),
    copyToClipboard: (filePaths) => ipcRenderer.invoke('photos:copyToClipboard', filePaths),
    convertPhotosToWebP: (ids) => ipcRenderer.invoke('photos:convertPhotosToWebP', ids),
    // F3：批量格式转换（漏暴露会导致调用即 not a function，审查 P1-5）
    convertPhotos: (ids, opts) => ipcRenderer.invoke('photos:convertPhotos', ids, opts),
    // M-03：从同名 XMP 回读元数据
    applyXmpSidecars: (ids) => ipcRenderer.invoke('photos:applyXmpSidecars', ids),
    // 右键「刷新缩略图 / 重新分析颜色」
    reanalyzeAssets: (ids, opts) => ipcRenderer.invoke('photos:reanalyzeAssets', ids, opts),
    // 右键「重新抓取封面」（视频/GIF）
    reextractVideoCover: (ids) => ipcRenderer.invoke('photos:reextractVideoCover', ids),
    // 右键「创建拼图」
    createCollage: (ids) => ipcRenderer.invoke('photos:createCollage', ids),
    // 右键「拷贝/保存当前画面」（视频/GIF）
    copyVideoFrame: (id) => ipcRenderer.invoke('photos:copyVideoFrame', id),
    saveVideoFrame: (id) => ipcRenderer.invoke('photos:saveVideoFrame', id),
    // —— 六期：书签 / 反地理编码 / 密码锁 ——
    addBookmark: (url, title) => ipcRenderer.invoke('photos:addBookmark', url, title),
    // C-02：批量收藏（进度事件 + 取消）；文本每行一个 URL
    addBookmarksBatch: (raw) => ipcRenderer.invoke('photos:addBookmarksBatch', raw),
    cancelBookmarkBatch: () => ipcRenderer.invoke('photos:cancelBookmarkBatch'),
    onBookmarkBatchProgress: (cb): (() => void) => {
      const listener = (_e, p): void => cb(p)
      ipcRenderer.on('photos:bookmarkBatchProgress', listener)
      return () => ipcRenderer.removeListener('photos:bookmarkBatchProgress', listener)
    },
    showInFolder: (filePath) => ipcRenderer.invoke('photos:showInFolder', filePath),
    reverseGeocode: (lat, lon) => ipcRenderer.invoke('photos:reverseGeocode', lat, lon),
    lockIsEnabled: () => ipcRenderer.invoke('photos:lockIsEnabled'),
    lockSetPassword: (password, oldPassword) =>
      ipcRenderer.invoke('photos:lockSetPassword', password, oldPassword),
    lockVerify: (password) => ipcRenderer.invoke('photos:lockVerify', password),
    lockClear: (password) => ipcRenderer.invoke('photos:lockClear', password),
    lockLock: () => ipcRenderer.invoke('photos:lockLock'),
    lockTouchIdStatus: () => ipcRenderer.invoke('photos:lockTouchIdStatus'),
    lockTouchIdSetEnabled: (enabled) => ipcRenderer.invoke('photos:lockTouchIdSetEnabled', enabled),
    lockTouchIdUnlock: () => ipcRenderer.invoke('photos:lockTouchIdUnlock'),
    fontInfo: (filePath) => ipcRenderer.invoke('photos:fontInfo', filePath),
    installedFontFamilies: () => ipcRenderer.invoke('photos:installedFontFamilies'),
    fontGlyphs: (filePath, codePoints) =>
      ipcRenderer.invoke('photos:fontGlyphs', filePath, codePoints),
    // F12：OCR 文字识别
    ocrStatus: () => ipcRenderer.invoke('photos:ocrStatus'),
    setOcrEnabled: (on) => ipcRenderer.invoke('photos:setOcrEnabled', on),
    setOcrLanguages: (languages) => ipcRenderer.invoke('photos:setOcrLanguages', languages),
    setOcrMinConfidence: (value) => ipcRenderer.invoke('photos:setOcrMinConfidence', value),
    runOcr: () => ipcRenderer.invoke('photos:runOcr'),
    // 文档正文抽取（officeparser）
    docTextStatus: () => ipcRenderer.invoke('photos:docTextStatus'),
    setDocTextEnabled: (on) => ipcRenderer.invoke('photos:setDocTextEnabled', on),
    runDocText: () => ipcRenderer.invoke('photos:runDocText'),
    officePreview: (id) => ipcRenderer.invoke('photos:officePreview', id),
    retryAnalysis: (id, stage) => ipcRenderer.invoke('photos:retryAnalysis', id, stage),
    ignoreAnalysis: (id, stage) => ipcRenderer.invoke('photos:ignoreAnalysis', id, stage),
    getProcessingState: () => ipcRenderer.invoke('photos:getProcessingState'),
    setProcessingPaused: (paused) => ipcRenderer.invoke('photos:setProcessingPaused', paused),
    retryFailedProcessing: () => ipcRenderer.invoke('photos:retryFailedProcessing'),
    cancelProcessing: () => ipcRenderer.invoke('photos:cancelProcessing'),
    chooseCustomThumbnail: (id) => ipcRenderer.invoke('photos:chooseCustomThumbnail', id),
    clearCustomThumbnail: (id) => ipcRenderer.invoke('photos:clearCustomThumbnail', id),
    // F-12：非破坏裁切封面（sidecar + 重新裁 custom.jpg）
    setCropThumbnail: (id, rect) => ipcRenderer.invoke('photos:setCropThumbnail', id, rect),
    getCropThumbnail: (id) => ipcRenderer.invoke('photos:getCropThumbnail', id),
    clearCropThumbnail: (id) => ipcRenderer.invoke('photos:clearCropThumbnail', id),
    // E-22：外部 AI 编辑器（固定预设，产物回库为新素材）
    listExternalEditors: () => ipcRenderer.invoke('photos:listExternalEditors'),
    runExternalEdit: (id, preset) => ipcRenderer.invoke('photos:runExternalEdit', id, preset),
    // F18：ZIP 内容浏览
    listZipEntries: (id, parentPath) => ipcRenderer.invoke('photos:listZipEntries', id, parentPath),
    extractZipEntry: (id, entryName, parentPath) =>
      ipcRenderer.invoke('photos:extractZipEntry', id, entryName, parentPath),
    readTextFile: (filePath, maxBytes) =>
      ipcRenderer.invoke('photos:readTextFile', filePath, maxBytes),
    clipServer: {
      getConfig: () => ipcRenderer.invoke('clipServer:getConfig'),
      getAudit: () => ipcRenderer.invoke('clipServer:getAudit'),
      regenerateToken: () => ipcRenderer.invoke('clipServer:regenerateToken'),
      listTokens: () => ipcRenderer.invoke('clipServer:listTokens'),
      createToken: (input) => ipcRenderer.invoke('clipServer:createToken', input),
      revokeToken: (id) => ipcRenderer.invoke('clipServer:revokeToken', id)
    },
    onProcessing: (callback): (() => void) => {
      const listener = (_event, progress): void => callback(progress)
      ipcRenderer.on('photos:processing', listener)
      return () => ipcRenderer.removeListener('photos:processing', listener)
    },
    // 十五轮 A1：存量数据回填（file_size/fs 日期）完成，渲染层应刷新素材列表
    onBackfilled: (callback): (() => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('photos:backfilled', listener)
      return () => ipcRenderer.removeListener('photos:backfilled', listener)
    },
    selectFolder: () => ipcRenderer.invoke('photos:selectFolder'),
    selectEaglePack: () => ipcRenderer.invoke('photos:selectEaglePack'),
    selectFiles: () => ipcRenderer.invoke('photos:selectFiles'),
    importFolderTree: (folderPath, parentId, duplicatePolicy) =>
      ipcRenderer.invoke('photos:importFolderTree', folderPath, parentId ?? null, duplicatePolicy),
    // M-01 / M-02：Eagle 库 / eaglepack 互操作
    importEagle: (eaglePath, parentId, conflict) =>
      ipcRenderer.invoke('photos:importEagle', eaglePath, parentId ?? null, conflict ?? 'skip'),
    exportEagle: (opts) => ipcRenderer.invoke('photos:exportEagle', opts),
    // —— §2.A 收集入口 ——
    importPaths: (filePaths, parentId, duplicatePolicy) =>
      ipcRenderer.invoke('photos:importPaths', filePaths, parentId ?? null, duplicatePolicy),
    getClipboardFiles: () => ipcRenderer.invoke('photos:getClipboardFiles'),
    // ⌘V 粘贴内存位图（截图/网页图）直接入库
    importBlob: (payload) => ipcRenderer.invoke('photos:importBlob', payload),
    // —— §3 L4 / §2.B 固定入口 ——
    getUnsorted: () => ipcRenderer.invoke('photos:getUnsorted'),
    getRecent: (limit) => ipcRenderer.invoke('photos:getRecent', limit),
    getRecentViewed: (limit) => ipcRenderer.invoke('photos:getRecentViewed', limit),
    setLastViewed: (id) => ipcRenderer.invoke('photos:setLastViewed', id),
    getSidebarCounts: () => ipcRenderer.invoke('photos:getSidebarCounts'),
    exportSelected: (photoIds, opts) => ipcRenderer.invoke('photos:exportSelected', photoIds, opts),
    exportCsv: (photoIds) => ipcRenderer.invoke('photos:exportCsv', photoIds),
    exportMetadata: (opts) => ipcRenderer.invoke('photos:exportMetadata', opts),
    importMetadata: () => ipcRenderer.invoke('photos:importMetadata'),
    // D-012 二轮 R2/R4/R5
    copyText: (text) => ipcRenderer.invoke('photos:copyText', text),
    // B-24：Alt+拖动时交给系统原生拖拽（CF_HDROP / macOS file promise）
    startDrag: (filePaths) => ipcRenderer.invoke('photos:startDrag', filePaths),
    getClipboardText: () => ipcRenderer.invoke('photos:getClipboardText'),
    copyThumbToClipboard: (id) => ipcRenderer.invoke('photos:copyThumbToClipboard', id),
    copyBase64: (id) => ipcRenderer.invoke('photos:copyBase64', id),
    // 右键「反向图搜」：位图进系统剪贴板 + 打开引擎页（引擎清单见 main/utils/reverseSearch）
    reverseImageSearch: (payload) => ipcRenderer.invoke('photos:reverseImageSearch', payload),
    openWithDefault: (filePath) => ipcRenderer.invoke('photos:openWithDefault', filePath),
    duplicate: (id) => ipcRenderer.invoke('photos:duplicate', id),
    replaceFile: (id) => ipcRenderer.invoke('photos:replaceFile', id),
    setPinned: (id, pinned) => ipcRenderer.invoke('photos:setPinned', id, pinned),
    exportFolder: (folderId) => ipcRenderer.invoke('photos:exportFolder', folderId),
    setFolderPassword: (folderId, password, oldPassword) =>
      ipcRenderer.invoke('photos:setFolderPassword', folderId, password, oldPassword),
    removeFolderPassword: (folderId, password) =>
      ipcRenderer.invoke('photos:removeFolderPassword', folderId, password),
    verifyFolderPassword: (folderId, password) =>
      ipcRenderer.invoke('photos:verifyFolderPassword', folderId, password),
    folderHasPassword: (folderId) => ipcRenderer.invoke('photos:folderHasPassword', folderId),
    setFolderCover: (folderId, photoId) =>
      ipcRenderer.invoke('photos:setFolderCover', folderId, photoId),
    setFolderDescription: (folderId, description) =>
      ipcRenderer.invoke('photos:setFolderDescription', folderId, description),
    setFolderViewSettings: (folderId, settings) =>
      ipcRenderer.invoke('photos:setFolderViewSettings', folderId, settings),
    // 十五轮 D19：文件夹颜色（null=恢复自动色）
    setFolderColor: (folderId, hex) => ipcRenderer.invoke('photos:setFolderColor', folderId, hex)
  },
  // G1：图像向量档（模型按需下载 + 全库建索引 + 向量找相似）
  vectors: {
    status: () => ipcRenderer.invoke('vectors:status'),
    download: () => ipcRenderer.invoke('vectors:download'),
    indexAll: (rebuild) => ipcRenderer.invoke('vectors:indexAll', Boolean(rebuild)),
    cancelIndex: () => ipcRenderer.invoke('vectors:cancelIndex'),
    clearVectors: () => ipcRenderer.invoke('vectors:clearVectors'),
    removeModel: () => ipcRenderer.invoke('vectors:removeModel'),
    similar: (photoId, topK) => ipcRenderer.invoke('vectors:similar', photoId, topK),
    search: (query, topK) => ipcRenderer.invoke('vectors:search', String(query ?? ''), topK),
    similarByImage: (filePath, topK) =>
      ipcRenderer.invoke('vectors:similarByImage', String(filePath ?? ''), topK)
  },
  // P1 标注 comments[]：id 与数字都由主进程复核，渲染层传不进路径
  annotations: {
    list: (photoId) => ipcRenderer.invoke('annotations:list', String(photoId ?? '')),
    create: (photoId, input) =>
      ipcRenderer.invoke('annotations:create', String(photoId ?? ''), input),
    update: (id, photoId, input) =>
      ipcRenderer.invoke('annotations:update', String(id ?? ''), String(photoId ?? ''), input),
    remove: (id, photoId) =>
      ipcRenderer.invoke('annotations:remove', String(id ?? ''), String(photoId ?? '')),
    // M3 · 批量计数（卡片角标）：列表原样透传，逐 id 形状由主进程过 isAnnotationIdLike
    count: (photoIds) => ipcRenderer.invoke('annotations:count', photoIds)
  },
  // P1：音频波形 + BPM（波形 400 B/条不随列表下发，打开预览时按 id 单独取一次）
  audio: {
    waveform: (photoId) => ipcRenderer.invoke('audio:waveform', String(photoId ?? '')),
    // D-14：本地 Whisper 转写（不可用时 transcriber.available=false）
    transcriber: () => ipcRenderer.invoke('audio:transcriber'),
    transcript: (photoId) => ipcRenderer.invoke('audio:transcript', String(photoId ?? '')),
    transcribe: (photoId) => ipcRenderer.invoke('audio:transcribe', String(photoId ?? ''))
  },
  // P1：视频同目录字幕（只传 id，路径由主进程从库里取）
  video: {
    subtitles: (photoId) => ipcRenderer.invoke('video:subtitles', String(photoId ?? '')),
    // D-15：镜头/关键帧（打开预览时读缓存；手动触发检测）
    getShots: (photoId) => ipcRenderer.invoke('video:getShots', String(photoId ?? '')),
    detectShots: (photoId) => ipcRenderer.invoke('video:detectShots', String(photoId ?? ''))
  },
  // P1 图片就地编辑：只传 id 与枚举，路径由主进程从库里取
  edit: {
    canEdit: (photoId) => ipcRenderer.invoke('edit:canRotate', String(photoId ?? '')),
    rotate: (photoId, degrees) => ipcRenderer.invoke('edit:rotate', String(photoId ?? ''), degrees),
    flip: (photoId, axis) => ipcRenderer.invoke('edit:flip', String(photoId ?? ''), axis)
  },
  // 搜索链：中文分词取词（词典只在主进程一份，两侧共用同一套词）
  search: {
    segmentWords: (query) => ipcRenderer.invoke('search:segmentWords', String(query ?? '')),
    segmentStatus: () => ipcRenderer.invoke('search:segmentStatus')
  },
  // 屏幕录制相关 API
  notification: {
    // 通用通知
    show: (type, title, body, options) =>
      ipcRenderer.invoke('notification:show', type, title, body, options),
    // 番茄钟通知
    pomodoro: (type, message) => ipcRenderer.invoke('notification:pomodoro', type, message),
    // 屏幕录制通知
    recording: (type, message) => ipcRenderer.invoke('notification:recording', type, message),
    // 信息通知
    info: (title, body, options) => ipcRenderer.invoke('notification:info', title, body, options),
    // 成功通知
    success: (title, body, options) =>
      ipcRenderer.invoke('notification:success', title, body, options),
    // 警告通知
    warning: (title, body, options) =>
      ipcRenderer.invoke('notification:warning', title, body, options),
    // 错误通知
    error: (title, body, options) => ipcRenderer.invoke('notification:error', title, body, options),
    // 关闭通知
    close: (id) => ipcRenderer.invoke('notification:close', id),
    // 关闭所有通知
    closeAll: () => ipcRenderer.invoke('notification:closeAll'),
    // B10：订阅通知的点击/关闭事件（{ id, kind }）；返回取消订阅函数
    onEvent: (cb): (() => void) => {
      const listener = (_e, payload): void => cb(payload)
      ipcRenderer.on('notification:event', listener)
      return () => ipcRenderer.removeListener('notification:event', listener)
    }
  },
  // 媒体工具箱（后台队列）：提交/取消/列表/能力探测与进度事件，产物入库为新素材
  mediaTools: {
    start: (request) => ipcRenderer.invoke('photos:mediaToolStart', request),
    cancel: (jobId) => ipcRenderer.invoke('photos:mediaToolCancel', jobId),
    list: () => ipcRenderer.invoke('photos:mediaToolList'),
    capabilities: () => ipcRenderer.invoke('photos:mediaToolCapabilities'),
    probeExiftool: () => ipcRenderer.invoke('photos:mediaToolProbeExiftool'),
    setExiftoolPath: (path) => ipcRenderer.invoke('photos:mediaToolSetExiftoolPath', path),
    pickExiftool: () => ipcRenderer.invoke('photos:mediaToolPickExiftool'),
    onProgress: (cb): (() => void) => {
      const listener = (_e, progress): void => cb(progress)
      ipcRenderer.on('photos:mediaToolProgress', listener)
      return () => ipcRenderer.removeListener('photos:mediaToolProgress', listener)
    }
  },
  // ── Leaf × Frond 合并域（应用域 leaf-app.db）──
  frond: {
    snippets: {
      list: (filters) => ipcRenderer.invoke('frond:snippets:list', filters),
      page: (filters, limit, offset) =>
        ipcRenderer.invoke('frond:snippets:page', filters, limit, offset),
      quickSearch: (query, limit) => ipcRenderer.invoke('frond:snippets:quickSearch', query, limit),
      get: (id) => ipcRenderer.invoke('frond:snippets:get', id),
      add: (snippet) => ipcRenderer.invoke('frond:snippets:add', snippet),
      update: (id, updates) => ipcRenderer.invoke('frond:snippets:update', id, updates),
      delete: (id) => ipcRenderer.invoke('frond:snippets:delete', id),
      restore: (id) => ipcRenderer.invoke('frond:snippets:restore', id),
      permanentDelete: (id) => ipcRenderer.invoke('frond:snippets:permanentDelete', id),
      duplicate: (id) => ipcRenderer.invoke('frond:snippets:duplicate', id),
      statistics: () => ipcRenderer.invoke('frond:snippets:statistics'),
      emptyTrash: () => ipcRenderer.invoke('frond:snippets:emptyTrash'),
      exportAll: () => ipcRenderer.invoke('frond:snippets:exportAll'),
      importFile: () => ipcRenderer.invoke('frond:snippets:importFile'),
      importEspanso: () => ipcRenderer.invoke('frond:snippets:importEspanso'),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:snippets:changed', listener)
        return () => ipcRenderer.removeListener('frond:snippets:changed', listener)
      }
    },
    folders: {
      list: () => ipcRenderer.invoke('frond:folders:list'),
      tree: () => ipcRenderer.invoke('frond:folders:tree'),
      add: (folder) => ipcRenderer.invoke('frond:folders:add', folder),
      update: (id, updates) => ipcRenderer.invoke('frond:folders:update', id, updates),
      delete: (id) => ipcRenderer.invoke('frond:folders:delete', id),
      canMove: (id, targetParentId) =>
        ipcRenderer.invoke('frond:folders:canMove', id, targetParentId),
      updateOrder: (id, newParentId, orderIndex) =>
        ipcRenderer.invoke('frond:folders:updateOrder', id, newParentId, orderIndex),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:folders:changed', listener)
        return () => ipcRenderer.removeListener('frond:folders:changed', listener)
      }
    },
    tags: {
      list: () => ipcRenderer.invoke('frond:tags:list'),
      add: (name, opts) => ipcRenderer.invoke('frond:tags:add', name, opts),
      update: (id, updates) => ipcRenderer.invoke('frond:tags:update', id, updates),
      delete: (id) => ipcRenderer.invoke('frond:tags:delete', id),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:tags:changed', listener)
        return () => ipcRenderer.removeListener('frond:tags:changed', listener)
      }
    },
    pomodoro: {
      tasks: () => ipcRenderer.invoke('frond:pomodoro:tasks'),
      addTask: (title, options) => ipcRenderer.invoke('frond:pomodoro:addTask', title, options),
      updateTask: (id, updates) => ipcRenderer.invoke('frond:pomodoro:updateTask', id, updates),
      completeTask: (id) => ipcRenderer.invoke('frond:pomodoro:completeTask', id),
      deleteTask: (id) => ipcRenderer.invoke('frond:pomodoro:deleteTask', id),
      taskSummary: (id) => ipcRenderer.invoke('frond:pomodoro:taskSummary', id),
      records: () => ipcRenderer.invoke('frond:pomodoro:records'),
      todayRecords: () => ipcRenderer.invoke('frond:pomodoro:todayRecords'),
      addRecord: (record) => ipcRenderer.invoke('frond:pomodoro:addRecord', record),
      recordDetail: (id) => ipcRenderer.invoke('frond:pomodoro:recordDetail', id),
      updateRecordNote: (id, note) =>
        ipcRenderer.invoke('frond:pomodoro:updateRecordNote', id, note),
      statistics: () => ipcRenderer.invoke('frond:pomodoro:statistics'),
      dailyTrend: (days) => ipcRenderer.invoke('frond:pomodoro:dailyTrend', days),
      focusHeatmap: (days) => ipcRenderer.invoke('frond:pomodoro:focusHeatmap', days),
      projectDistribution: (from, to) =>
        ipcRenderer.invoke('frond:pomodoro:projectDistribution', from, to),
      taskCompletionStats: (from, to) =>
        ipcRenderer.invoke('frond:pomodoro:taskCompletionStats', from, to),
      settings: () => ipcRenderer.invoke('frond:pomodoro:settings'),
      saveSettings: (settings) => ipcRenderer.invoke('frond:pomodoro:saveSettings', settings),
      projects: () => ipcRenderer.invoke('frond:pomodoro:projects'),
      addProject: (name, color) => ipcRenderer.invoke('frond:pomodoro:addProject', name, color),
      deleteProject: (id) => ipcRenderer.invoke('frond:pomodoro:deleteProject', id),
      projectSettings: (projectId) =>
        ipcRenderer.invoke('frond:pomodoro:projectSettings', projectId),
      saveProjectSettings: (projectId, overrides) =>
        ipcRenderer.invoke('frond:pomodoro:saveProjectSettings', projectId, overrides),
      timerStates: () => ipcRenderer.invoke('frond:pomodoro:timerStates'),
      saveTimerState: (projectId, state) =>
        ipcRenderer.invoke('frond:pomodoro:saveTimerState', projectId, state),
      deleteTimerState: (projectId) =>
        ipcRenderer.invoke('frond:pomodoro:deleteTimerState', projectId),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:pomodoro:changed', listener)
        return () => ipcRenderer.removeListener('frond:pomodoro:changed', listener)
      },
      runtimeSnapshot: () => ipcRenderer.invoke('frond:pomodoro:runtimeSnapshot'),
      syncRuntime: (patch) => ipcRenderer.invoke('frond:pomodoro:syncRuntime', patch),
      runtimeReady: () => ipcRenderer.invoke('frond:pomodoro:runtimeReady'),
      runtimeUnready: () => ipcRenderer.invoke('frond:pomodoro:runtimeUnready'),
      runtimeCommand: (command) => ipcRenderer.invoke('frond:pomodoro:runtimeCommand', command),
      focusMain: () => ipcRenderer.invoke('frond:pomodoro:focusMain'),
      miniShow: () => ipcRenderer.invoke('frond:pomodoro:miniShow'),
      miniHide: () => ipcRenderer.invoke('frond:pomodoro:miniHide'),
      miniToggle: () => ipcRenderer.invoke('frond:pomodoro:miniToggle'),
      miniIsVisible: () => ipcRenderer.invoke('frond:pomodoro:miniIsVisible'),
      onMiniUpdate: (cb) => {
        const listener = (_event, snapshot): void => cb(snapshot)
        ipcRenderer.on('frond:pomodoro:mini:update', listener)
        return () => ipcRenderer.removeListener('frond:pomodoro:mini:update', listener)
      },
      onCommand: (cb) => {
        const listener = (_event, command): void => cb(command)
        ipcRenderer.on('frond:pomodoro:command', listener)
        return () => ipcRenderer.removeListener('frond:pomodoro:command', listener)
      }
    },
    notes: {
      list: (filter) => ipcRenderer.invoke('frond:notes:list', filter),
      get: (id) => ipcRenderer.invoke('frond:notes:get', id),
      openFloating: (id) => ipcRenderer.invoke('frond:notes:openFloating', id),
      closeFloating: (id) => ipcRenderer.invoke('frond:notes:closeFloating', id),
      add: (note) => ipcRenderer.invoke('frond:notes:add', note),
      update: (id, updates) => ipcRenderer.invoke('frond:notes:update', id, updates),
      trash: (id) => ipcRenderer.invoke('frond:notes:trash', id),
      restore: (id) => ipcRenderer.invoke('frond:notes:restore', id),
      permanentDelete: (id) => ipcRenderer.invoke('frond:notes:permanentDelete', id),
      emptyTrash: () => ipcRenderer.invoke('frond:notes:emptyTrash'),
      togglePin: (id) => ipcRenderer.invoke('frond:notes:togglePin', id),
      statistics: () => ipcRenderer.invoke('frond:notes:statistics'),
      folders: () => ipcRenderer.invoke('frond:notes:folders'),
      addFolder: (name) => ipcRenderer.invoke('frond:notes:addFolder', name),
      updateFolder: (id, name) => ipcRenderer.invoke('frond:notes:updateFolder', id, name),
      deleteFolder: (id) => ipcRenderer.invoke('frond:notes:deleteFolder', id),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:notes:changed', listener)
        return () => ipcRenderer.removeListener('frond:notes:changed', listener)
      }
    },
    reminders: {
      list: (filter) => ipcRenderer.invoke('frond:reminders:list', filter),
      get: (id) => ipcRenderer.invoke('frond:reminders:get', id),
      create: (data) => ipcRenderer.invoke('frond:reminders:create', data),
      update: (id, patch) => ipcRenderer.invoke('frond:reminders:update', id, patch),
      complete: (id) => ipcRenderer.invoke('frond:reminders:complete', id),
      uncomplete: (id) => ipcRenderer.invoke('frond:reminders:uncomplete', id),
      remove: (id) => ipcRenderer.invoke('frond:reminders:remove', id),
      permanentDelete: (id) => ipcRenderer.invoke('frond:reminders:permanentDelete', id),
      countActive: () => ipcRenderer.invoke('frond:reminders:countActive'),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:reminders:changed', listener)
        return () => ipcRenderer.removeListener('frond:reminders:changed', listener)
      }
    },
    calendar: {
      status: () => ipcRenderer.invoke('frond:calendar:status'),
      requestAccess: () => ipcRenderer.invoke('frond:calendar:requestAccess'),
      next: () => ipcRenderer.invoke('frond:calendar:next'),
      schedule: (days) => ipcRenderer.invoke('frond:calendar:schedule', days),
      range: (fromMs, toMs) => ipcRenderer.invoke('frond:calendar:range', fromMs, toMs),
      createEvent: (input, provider) =>
        ipcRenderer.invoke('frond:calendar:createEvent', input, provider),
      updateEvent: (id, input) => ipcRenderer.invoke('frond:calendar:updateEvent', id, input),
      deleteEvent: (id) => ipcRenderer.invoke('frond:calendar:deleteEvent', id),
      setAutoJoin: (enabled) => ipcRenderer.invoke('frond:calendar:setAutoJoin', enabled),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:calendar:changed', listener)
        return () => ipcRenderer.removeListener('frond:calendar:changed', listener)
      }
    },
    automation: {
      list: () => ipcRenderer.invoke('frond:automation:list'),
      save: (tasks) => ipcRenderer.invoke('frond:automation:save', tasks),
      runNow: (id) => ipcRenderer.invoke('frond:automation:runNow', id),
      lastDigest: () => ipcRenderer.invoke('frond:automation:lastDigest'),
      setEnabled: (id, enabled) => ipcRenderer.invoke('frond:automation:setEnabled', id, enabled)
    },
    scripts: {
      list: () => ipcRenderer.invoke('frond:scripts:list'),
      run: (id) => ipcRenderer.invoke('frond:scripts:run', id),
      openDir: () => ipcRenderer.invoke('frond:scripts:openDir')
    },
    prefs: {
      getAll: () => ipcRenderer.invoke('frond:prefs:getAll'),
      get: (key) => ipcRenderer.invoke('frond:prefs:get', key),
      set: (key, value) => ipcRenderer.invoke('frond:prefs:set', key, value),
      delete: (key) => ipcRenderer.invoke('frond:prefs:delete', key),
      onChanged: (cb) => {
        const listener = (): void => cb()
        ipcRenderer.on('frond:preferences:changed', listener)
        return () => ipcRenderer.removeListener('frond:preferences:changed', listener)
      }
    },
    launcher: {
      toggle: () => ipcRenderer.invoke('frond:launcher:toggle'),
      show: () => ipcRenderer.invoke('frond:launcher:show'),
      hide: () => ipcRenderer.invoke('frond:launcher:hide'),
      setExpanded: (expanded) => ipcRenderer.invoke('frond:launcher:setExpanded', expanded),
      focusMain: () => ipcRenderer.invoke('frond:launcher:focusMain'),
      openRoute: (route) => ipcRenderer.invoke('frond:launcher:openRoute', route),
      openExternal: (url) => ipcRenderer.invoke('frond:launcher:openExternal', url),
      onNavigate: (cb) => {
        const listener = (_e: Electron.IpcRendererEvent, route: string): void => cb(route)
        ipcRenderer.on('frond:navigate', listener)
        return () => ipcRenderer.removeListener('frond:navigate', listener)
      },
      getConfig: () => ipcRenderer.invoke('frond:launcher:getConfig'),
      setConfig: (patch) => ipcRenderer.invoke('frond:launcher:setConfig', patch),
      onVisibility: (cb) => {
        const listener = (_e: Electron.IpcRendererEvent, visible: boolean): void => cb(visible)
        ipcRenderer.on('frond:launcher:visibility', listener)
        return () => ipcRenderer.removeListener('frond:launcher:visibility', listener)
      }
    },
    expansion: {
      getConfig: () => ipcRenderer.invoke('frond:expansion:getConfig'),
      setConfig: (patch) => ipcRenderer.invoke('frond:expansion:setConfig', patch),
      probe: () => ipcRenderer.invoke('frond:expansion:probe'),
      openAccessibility: () => ipcRenderer.invoke('frond:expansion:openAccessibility')
    },
    hyperKey: {
      getConfig: () => ipcRenderer.invoke('frond:hyperKey:getConfig'),
      setEnabled: (enabled) => ipcRenderer.invoke('frond:hyperKey:setEnabled', enabled),
      setQuickPress: (action) => ipcRenderer.invoke('frond:hyperKey:setQuickPress', action)
    },
    shield: {
      show: () => ipcRenderer.invoke('frond:shield:show'),
      hide: () => ipcRenderer.invoke('frond:shield:hide'),
      toggle: () => ipcRenderer.invoke('frond:shield:toggle'),
      getConfig: () => ipcRenderer.invoke('frond:shield:getConfig'),
      setConfig: (patch) => ipcRenderer.invoke('frond:shield:setConfig', patch),
      temporaryAllow: () => ipcRenderer.invoke('frond:shield:temporaryAllow'),
      currentInfo: () => ipcRenderer.invoke('frond:shield:currentInfo'),
      onInfo: (cb) => {
        const listener = (_event, info): void => cb(info)
        ipcRenderer.on('frond:shield:info', listener)
        return () => ipcRenderer.removeListener('frond:shield:info', listener)
      }
    },
    app: {
      info: () => ipcRenderer.invoke('frond:app:info'),
      displayInfo: () => ipcRenderer.invoke('frond:app:displayInfo')
    },
    system: {
      browserTabs: {
        list: () => ipcRenderer.invoke('frond:system:browserTabs:list'),
        activate: (tab) => ipcRenderer.invoke('frond:system:browserTabs:activate', tab)
      },
      windows: {
        list: () => ipcRenderer.invoke('frond:system:windows:list'),
        activate: (target) => ipcRenderer.invoke('frond:system:windows:activate', target)
      },
      processes: {
        list: () => ipcRenderer.invoke('frond:system:processes:list'),
        kill: (pid) => ipcRenderer.invoke('frond:system:processes:kill', pid)
      },
      menuBar: {
        list: () => ipcRenderer.invoke('frond:system:menuBar:list'),
        trigger: (segments, title) =>
          ipcRenderer.invoke('frond:system:menuBar:trigger', segments, title)
      },
      trash: {
        list: () => ipcRenderer.invoke('frond:system:trash:list'),
        empty: () => ipcRenderer.invoke('frond:system:trash:empty'),
        restore: (itemPath) => ipcRenderer.invoke('frond:system:trash:restore', itemPath),
        delete: (itemPath) => ipcRenderer.invoke('frond:system:trash:delete', itemPath),
        open: () => ipcRenderer.invoke('frond:system:trash:open')
      }
    },
    applications: {
      list: () => ipcRenderer.invoke('frond:applications:list'),
      refresh: () => ipcRenderer.invoke('frond:applications:refresh'),
      launch: (appPath) => ipcRenderer.invoke('frond:applications:launch', appPath)
    },
    systemCommands: {
      ids: () => ipcRenderer.invoke('frond:systemCommands:ids'),
      run: (id) => ipcRenderer.invoke('frond:systemCommands:run', id)
    },
    legacyImport: {
      candidates: () => ipcRenderer.invoke('frond:import:candidates'),
      pickSource: () => ipcRenderer.invoke('frond:import:pickSource'),
      run: (options) => ipcRenderer.invoke('frond:import:run', options),
      onDone: (cb) => {
        const listener = (_e: Electron.IpcRendererEvent, report: Parameters<typeof cb>[0]): void =>
          cb(report)
        ipcRenderer.on('frond:import:done', listener)
        return () => ipcRenderer.removeListener('frond:import:done', listener)
      },
      onProgress: (cb) => {
        const listener = (
          _e: Electron.IpcRendererEvent,
          progress: Parameters<typeof cb>[0]
        ): void => cb(progress)
        ipcRenderer.on('frond:import:progress', listener)
        return () => ipcRenderer.removeListener('frond:import:progress', listener)
      }
    },
    clipboard: {
      list: (query, limit) => ipcRenderer.invoke('frond:clipboard:list', query, limit),
      add: (text) => ipcRenderer.invoke('frond:clipboard:add', text),
      remove: (id) => ipcRenderer.invoke('frond:clipboard:remove', id),
      togglePin: (id) => ipcRenderer.invoke('frond:clipboard:togglePin', id),
      clear: (keepPinned) => ipcRenderer.invoke('frond:clipboard:clear', keepPinned),
      stats: () => ipcRenderer.invoke('frond:clipboard:stats'),
      getCaptureEnabled: () => ipcRenderer.invoke('frond:clipboard:getCaptureEnabled'),
      setCaptureEnabled: (enabled) =>
        ipcRenderer.invoke('frond:clipboard:setCaptureEnabled', enabled),
      copy: (id) => ipcRenderer.invoke('frond:clipboard:copy', id),
      pasteBack: (id) => ipcRenderer.invoke('frond:clipboard:pasteBack', id),
      decodeQr: (id) => ipcRenderer.invoke('frond:clipboard:decodeQr', id),
      ocr: (id) => ipcRenderer.invoke('frond:clipboard:ocr', id),
      thumbnail: (id) => ipcRenderer.invoke('frond:clipboard:thumbnail', id)
    },
    files: {
      status: () => ipcRenderer.invoke('frond:files:status'),
      pickRoots: () => ipcRenderer.invoke('frond:files:pickRoots'),
      indexRoots: (roots) => ipcRenderer.invoke('frond:files:indexRoots', roots),
      search: (query, limit) => ipcRenderer.invoke('frond:files:search', query, limit),
      clear: () => ipcRenderer.invoke('frond:files:clear'),
      reveal: (path) => ipcRenderer.invoke('frond:files:reveal', path),
      open: (path) => ipcRenderer.invoke('frond:files:open', path)
    },
    shots: {
      sync: () => ipcRenderer.invoke('frond:shots:sync'),
      search: (query, limit) => ipcRenderer.invoke('frond:shots:search', query, limit),
      latest: () => ipcRenderer.invoke('frond:shots:latest'),
      copyLatest: () => ipcRenderer.invoke('frond:shots:copyLatest'),
      stats: () => ipcRenderer.invoke('frond:shots:stats'),
      open: (path) => ipcRenderer.invoke('frond:shots:open', path),
      reveal: (path) => ipcRenderer.invoke('frond:shots:reveal', path),
      ocrPending: (limit) => ipcRenderer.invoke('frond:shots:ocrPending', limit)
    },
    ai: {
      status: () => ipcRenderer.invoke('frond:ai:status'),
      ask: (prompt, system) => ipcRenderer.invoke('frond:ai:ask', prompt, system)
    },
    aiChat: {
      status: () => ipcRenderer.invoke('frond:aiChat:status'),
      listSessions: () => ipcRenderer.invoke('frond:aiChat:listSessions'),
      getSession: (id) => ipcRenderer.invoke('frond:aiChat:getSession', id),
      createSession: (title) => ipcRenderer.invoke('frond:aiChat:createSession', title),
      renameSession: (id, title) => ipcRenderer.invoke('frond:aiChat:renameSession', id, title),
      deleteSession: (id) => ipcRenderer.invoke('frond:aiChat:deleteSession', id),
      clearSessions: () => ipcRenderer.invoke('frond:aiChat:clearSessions'),
      send: (req) => ipcRenderer.invoke('frond:aiChat:send', req),
      stop: (sessionId) => ipcRenderer.invoke('frond:aiChat:stop', sessionId),
      collectContext: (kind, text) => ipcRenderer.invoke('frond:aiChat:collectContext', kind, text),
      agentTools: () => ipcRenderer.invoke('frond:aiChat:agentTools'),
      agentStart: (req) => ipcRenderer.invoke('frond:aiChat:agentStart', req),
      agentApprove: (req) => ipcRenderer.invoke('frond:aiChat:agentApprove', req),
      agentStop: (taskId) => ipcRenderer.invoke('frond:aiChat:agentStop', taskId),
      onStream: (cb) => {
        // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
        const listener = (_e, chunk) => cb(chunk)
        ipcRenderer.on('frond:aiChat:stream', listener)
        return () => ipcRenderer.removeListener('frond:aiChat:stream', listener)
      },
      onAgentEvent: (cb) => {
        // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
        const listener = (_e, event) => cb(event)
        ipcRenderer.on('frond:aiChat:agent', listener)
        return () => ipcRenderer.removeListener('frond:aiChat:agent', listener)
      }
    },
    dictionary: {
      query: (word) => ipcRenderer.invoke('frond:dictionary:query', word),
      open: (word) => ipcRenderer.invoke('frond:dictionary:open', word)
    },
    searchHistory: {
      get: () => ipcRenderer.invoke('frond:searchHistory:get'),
      add: (query) => ipcRenderer.invoke('frond:searchHistory:add', query),
      clear: () => ipcRenderer.invoke('frond:searchHistory:clear')
    },
    plugins: {
      list: (force) => ipcRenderer.invoke('frond:plugins:list', force === true),
      setEnabled: (id, enabled) => ipcRenderer.invoke('frond:plugins:setEnabled', id, enabled),
      openDir: () => ipcRenderer.invoke('frond:plugins:openDir'),
      open: (id, cmd, args) => ipcRenderer.invoke('frond:plugins:open', id, cmd, args),
      close: () => ipcRenderer.invoke('frond:plugins:close'),
      active: () => ipcRenderer.invoke('frond:plugins:active'),
      importFolder: (dir) => ipcRenderer.invoke('frond:plugins:importFolder', dir),
      importZip: (zipPath) => ipcRenderer.invoke('frond:plugins:importZip', zipPath),
      uninstall: (id) => ipcRenderer.invoke('frond:plugins:uninstall', id),
      market: {
        list: () => ipcRenderer.invoke('frond:plugins:market:list'),
        refresh: () => ipcRenderer.invoke('frond:plugins:market:refresh'),
        install: (id, silent) =>
          ipcRenderer.invoke('frond:plugins:market:install', id, silent === true),
        checkUpdates: () => ipcRenderer.invoke('frond:plugins:market:checkUpdates'),
        getSettings: () => ipcRenderer.invoke('frond:plugins:market:getSettings'),
        setRemoteUrl: (url) => ipcRenderer.invoke('frond:plugins:market:setRemoteUrl', url),
        setAutoUpdate: (enabled) =>
          ipcRenderer.invoke('frond:plugins:market:setAutoUpdate', enabled === true)
      },
      dev: {
        list: () => ipcRenderer.invoke('frond:plugins:dev:list'),
        register: (dir) => ipcRenderer.invoke('frond:plugins:dev:register', dir),
        unregister: (id) => ipcRenderer.invoke('frond:plugins:dev:unregister', id),
        reload: (id) => ipcRenderer.invoke('frond:plugins:dev:reload', id)
      },
      contextActions: {
        list: () => ipcRenderer.invoke('frond:plugins:contextActions:list')
      },
      searchItems: {
        list: () => ipcRenderer.invoke('frond:plugins:searchItems:list')
      },
      onChanged: (cb) => {
        const listener = (_e: Electron.IpcRendererEvent): void => cb()
        ipcRenderer.on('frond:plugins:changed', listener)
        return () => ipcRenderer.removeListener('frond:plugins:changed', listener)
      }
    },
    aliases: {
      getAll: () => ipcRenderer.invoke('frond:aliases:getAll'),
      set: (commandKey, alias) => ipcRenderer.invoke('frond:aliases:set', commandKey, alias),
      remove: (commandKey, alias) => ipcRenderer.invoke('frond:aliases:remove', commandKey, alias)
    },
    usage: {
      stats: () => ipcRenderer.invoke('frond:usage:stats'),
      record: (moduleId) => ipcRenderer.invoke('frond:usage:record', moduleId),
      recent: (limit) => ipcRenderer.invoke('frond:usage:recent', limit)
    },
    mcp: {
      overview: () => ipcRenderer.invoke('mcp:overview'),
      setServers: (payload) => ipcRenderer.invoke('mcp:setServers', payload),
      connect: (id) => ipcRenderer.invoke('mcp:connect', { id }),
      stop: (id) => ipcRenderer.invoke('mcp:stop', { id }),
      callTool: (id, tool, args) => ipcRenderer.invoke('mcp:callTool', { id, tool, args }),
      toolCommands: () => ipcRenderer.invoke('mcp:toolCommands'),
      runTool: (id, tool, args) => ipcRenderer.invoke('mcp:runTool', { id, tool, args })
    }
  },
  screenshot: {
    save: (req) => ipcRenderer.invoke('screenshot.save', req),
    getSettings: () => ipcRenderer.invoke('screenshot.settings.get'),
    setSettings: (patch) => ipcRenderer.invoke('screenshot.settings.set', patch),
    closePin: (id) => ipcRenderer.invoke('screenshot.pin.close', { id }),
    dragPin: (dx, dy) => ipcRenderer.invoke('screenshot.pin.drag', { dx, dy }),
    getPinPayload: (id) => ipcRenderer.invoke('screenshot.pin.payload', { id }),
    /** 截图入库后主窗口刷新（返回取消订阅函数） */
    onImported: (cb): (() => void) => {
      const handler = (_e, p): void => cb(p)
      ipcRenderer.on('screenshot:imported', handler)
      return () => ipcRenderer.removeListener('screenshot:imported', handler)
    }
  }
}
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window.api = api
}
