/**
 * photos:* IPC 分片 B：查询/分页、回收站、智能夹、ZIP/OCR/文档预览、文件夹、批量操作与剪贴板复制。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { ClipboardItem, clipboard } from 'electron'
import { sanitizeIpcMessage } from './utils'
import { PhotoDataStore, type Photo, type SmartAlbumRules } from '../stores/PhotoDataStore'
import { getThumbnailService } from '../services/ThumbnailService'
import { listZipEntries, listNestedZipEntries, extractZipEntryDataUrl } from '../utils/zipBrowse'
import { ocrService } from '../services/OcrService'
import { docTextService } from '../services/DocTextService'
import { renderOfficePreviewHtml } from '../services/OfficePreviewService'
import { OFFICE_DOC_EXTENSIONS, extensionOf } from '@shared/assetTypes'
import { retryAnalysisStage, ignoreAnalysisStage } from '../services/AnalysisService'
import type { AnalysisStage } from '@shared/analysis'
import {
  folderHasPassword as folderHasPasswordSvc,
  removeFolderPassword as removeFolderPasswordSvc,
  setFolderPassword as setFolderPasswordSvc,
  verifyFolderPassword as verifyFolderPasswordSvc
} from '../services/FolderLockService'
import { pathToFileURL } from 'node:url'
import { photoFolderRepository, photoRepository } from '../db/repos'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import type { PageSortCol } from '../db/repos/PhotoRepository'
import { buildSmartAlbumWhere, type CompiledWhere } from '../db/smartAlbumRules'
import { getActiveLibrary } from '../modules/libraryRegistry'
import { screenshotFileName } from '../utils/screenshotFile'
import { explainSearchHits } from '../services/searchExplain'
import type { PhotoHandlerMap } from './photoIpcCommon'

export interface PhotoIpcManageDeps {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
}

export function createPhotoIpcManage(deps: PhotoIpcManageDeps): PhotoHandlerMap {
  const { photoStore, getAssetProcessing } = deps
  return {
    getById: (id: string) => photoStore.getPhotoById(id),
    getByPath: (filePath: string) => photoStore.getPhotoByPath(filePath),
    update: (id: string, updates: Partial<Photo>) => photoStore.updatePhoto(id, updates),
    delete: (id: string) => photoStore.deletePhoto(id),
    deleteMultiple: (ids: string[]) => photoStore.deletePhotos(ids),
    search: (query: string, alias?: boolean) => photoStore.searchPhotos(query, { alias }),
    filterByTags: (tags: string[]) => photoStore.filterPhotosByTags(tags),
    getFavorites: () => photoStore.getFavoritePhotos(),
    toggleFavorite: (id: string) => photoStore.toggleFavorite(id),
    setRating: (id: string, rating: number) => photoStore.setRating(id, rating),
    setDescription: (id: string, description: string) => photoStore.setDescription(id, description),
    updatePhotos: (ids: string[], updates: Partial<Photo>) => photoStore.updatePhotos(ids, updates),
    addTag: (id: string, tag: string) => photoStore.addTag(id, tag),
    removeTag: (id: string, tag: string) => photoStore.removeTag(id, tag),
    addTagToMultiple: (ids: string[], tag: string) => photoStore.addTagToPhotos(ids, tag),
    removeTagFromMultiple: (ids: string[], tag: string) => photoStore.removeTagFromPhotos(ids, tag),
    getAllTags: () => photoStore.getAllTags(),
    getCount: () => photoStore.getPhotoCount(),
    // 阶段 4.5 统计面板
    getStats: () => photoStore.getStatsDetail(),
    // 全库清除需带确认计数（审查 P3-22）：渲染层传它展示给用户的真实总数，
    // 与库内实际总数比对一致才执行——渲染层 bug 把空集/窗口当全库时直接拒绝
    clearAll: (expectedTotal?: number) => {
      const actual = photoStore.getPhotoCount()
      if (typeof expectedTotal === 'number' && expectedTotal !== actual) {
        throw new Error(`clearAll 确认计数不符（预期 ${expectedTotal}，实际 ${actual}）`)
      }
      photoStore.clearAllPhotos()
      return true
    },

    // —— 分页化阶段 1（docs/PAGINATION_DESIGN.md §4）：语义参数进、SQL 片段不出 ——
    // 渲染层只声明「看哪个视图」，where/params 全部在这里构造（信任模型与 pathPolicy 一致）
    getPage: (req: {
      view: 'all' | 'trash' | 'favorites' | 'folder' | 'search'
      folderId?: string
      /** 全局搜索词（FTS5 + 标签名；阶段 3 全局语义） */
      query?: string
      /** LibrarySort id（imported/name/size/rating/modified/created/extension/dimensions/duration）或旧列名 */
      sort?: string
      desc?: boolean
      cursor?: string
      limit?: number
      /** 阶段 3：筛选维度语义 spec（渲染层不可传 SQL 片段） */
      filters?: SmartAlbumRules
      /** D-04：关闭拼音/繁简/同义词/纠错扩展 */
      alias?: boolean
    }) => {
      const params: unknown[] = []
      let where: string
      // LibrarySort id → PageSortCol（旧列名直通）
      const SORT_MAP: Record<string, PageSortCol> = {
        imported: 'imported_at',
        imported_at: 'imported_at',
        name: 'file_name',
        file_name: 'file_name',
        size: 'file_size',
        file_size: 'file_size',
        rating: 'rating',
        modified: 'modified',
        created: 'created',
        taken: 'taken',
        taken_at: 'taken',
        extension: 'extension',
        dimensions: 'dimensions',
        duration: 'duration',
        deleted_at: 'deleted_at'
      }
      let sort: PageSortCol = SORT_MAP[req.sort ?? 'imported_at'] ?? 'imported_at'
      // 回收站排序固定 deleted_at DESC（与旧 getRecycleBinPhotos 行为一致）
      let forceDesc = false
      switch (req.view) {
        case 'trash':
          where = 'deleted_at IS NOT NULL'
          sort = 'deleted_at'
          forceDesc = true
          break
        case 'favorites':
          where = 'deleted_at IS NULL AND is_favorite = 1'
          break
        case 'folder':
          if (!req.folderId) throw new Error('photos:getPage: folderId required')
          if (!photoFolderRepository.getById(req.folderId)) {
            throw new Error('photos:getPage: folder not found')
          }
          where = 'deleted_at IS NULL AND folder_id = ?'
          params.push(req.folderId)
          break
        case 'search':
          where = 'deleted_at IS NULL'
          break
        case 'all':
        default:
          where = 'deleted_at IS NULL'
      }
      // 阶段 3：筛选维度下推（语义 spec → WHERE；buildSmartAlbumWhere 扩展已覆盖全部维度）
      let filterWhere: CompiledWhere | null = null
      if (req.filters) {
        filterWhere = buildSmartAlbumWhere(req.filters)
      }
      const mergedWhere = filterWhere
        ? `${where}${filterWhere.whereSql.trim() ? ` AND (${filterWhere.whereSql})` : ''}`
        : where
      const mergedParams = filterWhere ? [...params, ...filterWhere.params] : params
      const q = req.query?.trim() ?? ''
      if (req.view === 'search' && req.sort === 'relevance' && q) {
        const ranked = photoRepository.getSearchPageRanked({
          where: mergedWhere,
          params: mergedParams,
          query: q,
          limit: req.limit,
          alias: req.alias,
          cursor: req.cursor
        })
        ranked.items = ranked.items.map((p) => ({ ...p, searchHits: explainSearchHits(p, q) }))
        return ranked
      }
      const page = photoRepository.getPhotosPage({
        where: mergedWhere,
        params: mergedParams,
        sort,
        desc: forceDesc ? true : (req.desc ?? true),
        cursor: req.cursor,
        limit: req.limit
      })
      // D-07：搜索页给每条结果补内存态命中字段/片段（不落库、不参与排序）
      if (req.view === 'search' && req.query?.trim()) {
        page.items = page.items.map((p) => ({
          ...p,
          searchHits: explainSearchHits(p, req.query!.trim())
        }))
      }
      return page
    },

    // —— 回收站 ——
    getRecycleBin: () => photoStore.getRecycleBinPhotos(),
    restoreMultiple: (ids: string[]) => photoStore.restorePhotos(ids),
    clearRecycleBin: () => {
      const purgedIds = photoStore.clearRecycleBin()
      const thumbs = getThumbnailService()
      for (const id of purgedIds) thumbs.remove(id)
      return purgedIds
    },
    /** B-13：按保留期清理（0 = 关闭；返回清掉的 id，UI 负责提示数量） */
    purgeOldTrash: (days: number) => {
      const purgedIds = photoStore.purgeRecycleBinOlderThan(days)
      const thumbs = getThumbnailService()
      for (const id of purgedIds) thumbs.remove(id)
      return purgedIds
    },

    // —— 智能收藏夹 ——
    listSmartAlbums: () => photoStore.listSmartAlbums(),
    smartAlbumCounts: (ids: string[]) => photoStore.countSmartAlbums(ids),
    createSmartAlbum: (name: string, rules: SmartAlbumRules, parentId?: string | null) =>
      photoStore.createSmartAlbum(name, rules, parentId),
    updateSmartAlbum: (
      id: string,
      updates: { name?: string; rules?: SmartAlbumRules; parentId?: string | null }
    ) => photoStore.updateSmartAlbum(id, updates),
    // M4：侧栏右键「移动到…」（环防护在 repo，中文错误经 IPC 直出渲染层 toast）
    moveSmartAlbum: (id: string, parentId: string | null) =>
      photoStore.moveSmartAlbum(id, parentId),
    deleteSmartAlbum: (id: string) => photoStore.deleteSmartAlbum(id),
    getSmartAlbumPhotos: (id: string) => photoStore.getSmartAlbumPhotos(id),
    // M4：scope 带「待定父级」时实时计数按「子级 AND 祖先链」口径
    queryPhotosByRules: (
      rules: SmartAlbumRules,
      scope?: { parentId?: string | null; excludeId?: string }
    ) => photoStore.queryPhotosByRules(rules, scope),

    // —— 以图搜图 / 相似查重（二期） ——
    findSimilar: (photoId: string, threshold?: number) =>
      photoStore.findSimilarPhotos(photoId, threshold),
    getDuplicateGroups: (
      threshold?: number,
      opts?: { mode?: 'phash' | 'hash'; photoIds?: string[] }
    ) => photoStore.getDuplicatePhotoGroups(threshold, opts),

    // —— F18：ZIP 内容浏览（不解压入库，按需提取 ≤10MB 图片/文本项预览） ——
    listZipEntries: async (id: string, parentPath?: string) => {
      const photo = photoStore.getPhotoById(id)
      if (!photo || !/\.zip$/i.test(photo.fileName))
        return { ok: false, error: 'not a zip', entries: [] }
      try {
        const entries =
          typeof parentPath === 'string' && parentPath
            ? await listNestedZipEntries(photo.filePath, parentPath)
            : await listZipEntries(photo.filePath)
        return { ok: true, entries }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err), entries: [] }
      }
    },
    extractZipEntry: async (id: string, entryName: string, parentPath?: string) => {
      const photo = photoStore.getPhotoById(id)
      if (!photo || !/\.zip$/i.test(photo.fileName)) return { ok: false, error: 'not a zip' }
      try {
        const r = await extractZipEntryDataUrl(
          photo.filePath,
          String(entryName),
          typeof parentPath === 'string' ? parentPath : ''
        )
        if (!r) return { ok: false, error: 'unsupported or too large' }
        return { ok: true, ...r }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },

    // —— F12：OCR 文字识别 ——
    ocrStatus: () => {
      const s = ocrService.status()
      return {
        ...s,
        pendingTotal: photoStore
          .getPhotos()
          .filter(
            (p) => p.kind === 'image' && p.thumbStatus === 1 && !p.ocrText && p.ocrText !== ''
          ).length
      }
    },
    setOcrEnabled: (on: boolean) => {
      ocrService.setEnabled(Boolean(on))
      return ocrService.status()
    },
    setOcrLanguages: (languages: unknown) => {
      ocrService.setLanguages(languages)
      return ocrService.status()
    },
    setOcrMinConfidence: (value: unknown) => {
      ocrService.setMinConfidence(value)
      return ocrService.status()
    },
    runOcr: () => ({ queued: ocrService.runPending() }),

    // —— 文档正文抽取（officeparser，D 轴「可检索」）——
    docTextStatus: () => ({
      ...docTextService.status(),
      pendingTotal: photoRepository.countDocTextPending()
    }),
    setDocTextEnabled: (on: boolean) => {
      docTextService.setEnabled(Boolean(on))
      return {
        ...docTextService.status(),
        pendingTotal: photoRepository.countDocTextPending()
      }
    },
    runDocText: () => ({ queued: docTextService.runPending() }),

    // —— F-03：Office 文档可视预览（仅库内素材，HTML 白名单后交沙箱 iframe）——
    officePreview: async (id: string) => {
      const photo = photoRepository.getPhotoById(id)
      if (!photo) throw new Error('素材不存在')
      if (!OFFICE_DOC_EXTENSIONS.includes(extensionOf(photo.fileName))) {
        throw new Error('该格式不支持 Office 预览')
      }
      return renderOfficePreviewHtml(photo.filePath)
    },

    // —— E-10：单素材分析阶段重试/忽略 ——
    retryAnalysis: (id: string, stage: AnalysisStage) => retryAnalysisStage(id, stage),
    ignoreAnalysis: (id: string, stage: AnalysisStage) => ignoreAnalysisStage(id, stage),

    // —— 手动文件夹分组（五期） ——
    listPhotoFolders: () => photoStore.listFoldersSafe(),
    getFolderDeleteImpact: (id: string) => photoStore.getFolderDeleteImpact(id),
    deletePhotoFolder: (id: string, deleteImages?: boolean) =>
      photoStore.deletePhotoFolder(id, Boolean(deleteImages)),
    restorePhotoFolder: (undoToken: string) => photoStore.restorePhotoFolder(undoToken),
    setFolderDescription: (folderId: string, description: string): void => {
      photoFolderRepository.setDescription(folderId, description.trim() || null)
    },
    // 十二轮：文件夹独立视图设置（m005，null=跟随全局）
    setFolderViewSettings: (
      folderId: string,
      settings: { layout: string | null; sort: string | null; display: string | null }
    ): void => {
      photoFolderRepository.setViewSettings(folderId, settings)
    },
    // 十五轮 D19：文件夹颜色（null=恢复自动色）
    setFolderColor: (folderId: string, hex: string | null): void => {
      photoFolderRepository.setColor(folderId, hex)
    },
    createPhotoFolder: (name: string, parentId?: string | null) =>
      photoStore.createPhotoFolder(name, parentId),
    renamePhotoFolder: (id: string, name: string) => photoStore.renamePhotoFolder(id, name),
    // 二十四轮（Eagle 右键「移动文件夹」）：改父级，null=根级，含防环校验
    movePhotoFolder: (id: string, parentId: string | null): void =>
      photoStore.movePhotoFolder(id, parentId),
    // 二十四轮（Eagle 右键「文件夹图标」）：emoji 图标
    setFolderIcon: (id: string, icon: string | null): void => photoStore.setFolderIcon(id, icon),
    // 二十四轮（Eagle 右键「设置自动标签」）
    getFolderAutoTags: (id: string): string[] => photoStore.getFolderAutoTags(id),
    setFolderAutoTags: (id: string, tags: string[]): void => photoStore.setFolderAutoTags(id, tags),
    // F10：自由网格摆放（Eagle 自由网格，逐文件夹画布坐标）
    getFreeformPositions: (folderId: string) => photoStore.getFreeformPositions(folderId),
    setFreeformPositions: (
      folderId: string,
      items: Array<{ photoId: string; x: number; y: number; scale: number }>
    ): void => photoStore.setFreeformPositions(folderId, items),
    /** D-012 二轮 R4：文件夹密码保护（safeStorage 加密存 photo_folders.password） */
    setFolderPassword: (folderId: string, password: string, oldPassword?: string): void =>
      setFolderPasswordSvc(folderId, password, oldPassword),
    removeFolderPassword: (folderId: string, password: string): boolean =>
      removeFolderPasswordSvc(folderId, password),
    verifyFolderPassword: (folderId: string, password: string): boolean =>
      verifyFolderPasswordSvc(folderId, password),
    folderHasPassword: (folderId: string): boolean => folderHasPasswordSvc(folderId),
    setFolderCover: (folderId: string, photoId: string | null): void => {
      photoFolderRepository.setCover(folderId, photoId)
    },
    assignPhotosToFolder: (folderId: string | null, photoIds: string[]) =>
      photoStore.assignPhotosToFolder(folderId, photoIds),
    getFolderPhotos: (folderId: string) => photoStore.getFolderPhotos(folderId),

    // —— 批量操作（五期） ——
    renamePhotos: (
      items: Array<{ id: string; pattern?: string; start?: number; name?: string }>
    ) => {
      // {library} token 的取值来源：库名在注册表（photo 库 DB 里没有），求值前取好。
      // 注册表异常时按缺库处理（{library} 展开空串），不让改名被卡死
      let libraryName: string | undefined
      try {
        libraryName = getActiveLibrary().name
      } catch {
        /* 注册表为空/损坏：走缺省 */
      }
      return photoStore.renamePhotos(items, { libraryName })
    },
    // D-012：右键「复制文件」（macOS NSFilenamesPboardType，Finder 可直接粘贴）
    copyToClipboard: async (filePaths: string[]): Promise<boolean> => {
      if (!Array.isArray(filePaths) || filePaths.length === 0) return false
      const paths = filePaths.filter((p) => typeof p === 'string' && existsSync(p))
      if (paths.length === 0) return false
      // NSFilenamesPboardType 随 Electron 44 同步剪贴板 API 移除：改写 uri-list
      // （平台侧映射文件 URL 语义）+ 纯文本双份，路径不丢；Finder 能否直接当文件
      // 粘贴取决于平台映射，纯文本兜底保证路径始终可取
      await clipboard.write([
        new ClipboardItem({
          'text/uri-list': paths.map((p) => pathToFileURL(p).href).join('\n'),
          'text/plain': paths.join('\n')
        })
      ])
      return true
    },
    convertPhotosToWebP: async (ids: string[]) => {
      const count = await photoStore.convertPhotosToWebP(ids)
      return { count }
    },
    // 右键「重新抓取封面」（视频/GIF）：ffmpeg 重抽帧 → 重建 256/1024 缩略图
    reextractVideoCover: async (ids: string[]) => {
      const thumbs = getThumbnailService()
      const { extractVideoFrame } = await import('../services/AssetProcessingService')
      let ok = 0
      for (const id of ids) {
        try {
          const p = photoStore.getPhotoById(id)
          if (!p || !existsSync(p.filePath)) continue
          const isGif = p.fileName.toLowerCase().endsWith('.gif')
          if (p.kind !== 'video' && !isGif) continue
          const tmpFrame = join(tmpdir(), `leaf-cover_${id}_${Date.now()}.png`)
          try {
            await extractVideoFrame(p.filePath, tmpFrame)
            await thumbs.rasterize(tmpFrame, thumbs.pathFor(id, 256), 256)
            await thumbs.rasterize(tmpFrame, thumbs.pathFor(id, 1024), 1024)
            photoRepository.setThumbStatus(id, 1)
            ok += 1
          } finally {
            rmSync(tmpFrame, { force: true })
          }
        } catch {
          // 单个失败继续下一个
        }
      }
      return { ok }
    },
    // 右键「拷贝当前画面」（视频/GIF）：ffmpeg 抽帧 → 写剪贴板
    copyVideoFrame: async (id: string) => {
      const p = photoStore.getPhotoById(id)
      if (!p || !existsSync(p.filePath)) return { ok: false, error: '素材不存在' }
      const isGif = p.fileName.toLowerCase().endsWith('.gif')
      if (p.kind !== 'video' && !isGif) return { ok: false, error: '仅视频/GIF 支持画面拷贝' }
      const { extractVideoFrame } = await import('../services/AssetProcessingService')
      const tmpFrame = join(tmpdir(), `leaf-frame_${id}_${Date.now()}.png`)
      try {
        await extractVideoFrame(p.filePath, tmpFrame)
        await clipboard.write([
          new ClipboardItem({
            'image/png': new Blob([new Uint8Array(readFileSync(tmpFrame))], { type: 'image/png' })
          })
        ])
        return { ok: true }
      } finally {
        rmSync(tmpFrame, { force: true })
      }
    },
    // 右键「保存当前画面」（视频/GIF）：抽帧 → 落盘 → 入库为新素材
    saveVideoFrame: async (id: string) => {
      const p = photoStore.getPhotoById(id)
      if (!p || !existsSync(p.filePath)) return { ok: false, error: '素材不存在' }
      const isGif = p.fileName.toLowerCase().endsWith('.gif')
      if (p.kind !== 'video' && !isGif) return { ok: false, error: '仅视频/GIF 支持画面保存' }
      const { extractVideoFrame } = await import('../services/AssetProcessingService')
      const tmpFrame = join(tmpdir(), `leaf-frame_${id}_${Date.now()}.png`)
      try {
        await extractVideoFrame(p.filePath, tmpFrame)
        const dir = join(getActiveLibrary().path, 'screenshots')
        mkdirSync(dir, { recursive: true })
        const outPath = join(dir, `${screenshotFileName()} 画面.png`)
        copyFileSync(tmpFrame, outPath)
        const photo = photoStore.addPhoto(outPath)
        getAssetProcessing()?.enqueue(photo.id)
        return { ok: true, photoId: photo.id, filePath: outPath }
      } finally {
        rmSync(tmpFrame, { force: true })
      }
    },
    // 右键「创建拼图」：2-9 张图片网格合成一张并入库
    createCollage: async (ids: string[]) => {
      const sharp = (await import('sharp')).default
      const picked = ids
        .map((id) => photoStore.getPhotoById(id))
        .filter((p): p is NonNullable<ReturnType<typeof photoStore.getPhotoById>> => {
          return !!p && p.kind === 'image' && existsSync(p.filePath)
        })
      if (picked.length < 2) return { ok: false, error: '至少需要 2 张图片' }
      if (picked.length > 9) return { ok: false, error: '最多 9 张图片' }
      const cols = picked.length === 2 ? 2 : picked.length <= 4 ? 2 : 3
      const rows = Math.ceil(picked.length / cols)
      const cell = 800
      const composites: Array<{ input: Buffer; left: number; top: number }> = []
      for (let i = 0; i < picked.length; i++) {
        const col = i % cols
        const row = Math.floor(i / cols)
        const buf = await sharp(picked[i]!.filePath)
          .resize(cell, cell, { fit: 'cover' })
          .png()
          .toBuffer()
        composites.push({ input: buf, left: col * cell, top: row * cell })
      }
      const dir = join(getActiveLibrary().path, 'collage')
      mkdirSync(dir, { recursive: true })
      const outPath = join(dir, `${screenshotFileName()} 拼图.png`)
      await sharp({
        create: { width: cols * cell, height: rows * cell, channels: 3, background: '#ffffff' }
      })
        .composite(composites)
        .png()
        .toFile(outPath)
      const photo = photoStore.addPhoto(outPath)
      getAssetProcessing()?.enqueue(photo.id)
      return { ok: true, photoId: photo.id, filePath: outPath }
    },
    // 右键「刷新缩略图 / 重新分析颜色」：强制重建缩略图与/或重算主色板
    reanalyzeAssets: async (ids: string[], opts?: { thumbs?: boolean; palette?: boolean }) => {
      const thumbs = getThumbnailService()
      const { extractPalette } = await import('../services/AssetProcessingService')
      let ok = 0
      const failed: string[] = []
      for (const id of ids) {
        try {
          const p = photoStore.getPhotoById(id)
          if (!p || !existsSync(p.filePath)) continue
          if (p.kind !== 'image' && p.kind !== 'video') continue
          if (opts?.thumbs !== false) {
            thumbs.remove(id)
            await thumbs.ensure(id, p.filePath)
          }
          if (opts?.palette !== false) {
            const thumbPath = thumbs.getCachedPath(id, 256)
            if (thumbPath) {
              const palette = await extractPalette(thumbPath)
              photoRepository.updateBackfilledPalette(id, palette)
            }
          }
          ok += 1
        } catch {
          failed.push(id)
        }
      }
      return { ok, failed }
    },
    // F3：批量格式转换（webp/png/jpg/avif + 质量/最大宽度），产物入库为新素材
    convertPhotos: async (
      ids: string[],
      opts: { format: 'webp' | 'png' | 'jpg' | 'avif'; quality?: number; maxWidth?: number }
    ) => {
      const count = await photoStore.convertPhotos(ids, opts)
      return { count }
    },
    // M-03：从同名 XMP 回读评分/描述/关键词（只增标签，不删）
    applyXmpSidecars: async (ids: string[]) => photoStore.applyXmpSidecars(ids),

    // —— D-012 二轮 R2/R5 ——
    /** 复制文本到系统剪贴板（复制文件路径/标题/标签共用） */
    copyText: async (text: string): Promise<boolean> => {
      await clipboard.writeText(String(text ?? ''))
      return true
    },
    /** 读取系统剪贴板文本（粘贴标签用） */
    getClipboardText: async (): Promise<string> => clipboard.readText(),
  }
}
