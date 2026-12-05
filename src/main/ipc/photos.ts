import { extname, join, basename, relative, sep } from 'path'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  promises as fsPromises,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'node:os'
import type { BrowserWindow, OpenDialogOptions } from 'electron'
import { ClipboardItem, clipboard, dialog, ipcMain, nativeImage, shell } from 'electron'
import { pathToFileURL } from 'node:url'
import { extractPathsFromText } from '../utils/clipboardPaths'
import { showOpenDialogFor, showSaveDialogFor } from '../modules/dialogs'
import { getActiveLibrary, activeSubdir } from '../modules/libraryRegistry'
import { screenshotFileName } from '../utils/screenshotFile'
import { buildShareGalleryHtml, type GalleryItem } from '../utils/shareGallery'
import { registerPrefixedHandlers, sanitizeIpcMessage } from './utils'
import { log } from '../services/LogService'
import { taskRegistry } from '../services/TaskRegistry'
import { PHOTO_IPC_SCHEMAS } from './photosSchemas'
import { PhotoDataStore, type Photo, type SmartAlbumRules } from '../stores/PhotoDataStore'
import { photoRepository } from '../db/repos'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import { getThumbnailService } from '../services/ThumbnailService'
import { writeXmpSidecar } from '../services/xmpSidecar'
import { listInstalledFontFamilies } from '../services/systemFonts'
import { normalizeVariationAxes } from '../utils/fontMeta'
import { buildSmartAlbumWhere, type CompiledWhere } from '../db/smartAlbumRules'
import type { PageSortCol } from '../db/repos/PhotoRepository'
import fontkit from 'fontkit'
import { addBookmark as addBookmarkService } from '../services/BookmarkService'
import { addBookmarksBatch } from '../services/BookmarkService'
import {
  folderHasPassword as folderHasPasswordSvc,
  removeFolderPassword as removeFolderPasswordSvc,
  setFolderPassword as setFolderPasswordSvc,
  verifyFolderPassword as verifyFolderPasswordSvc
} from '../services/FolderLockService'
import { photoFolderRepository } from '../db/repos'
import { reverseGeocode as reverseGeocodeService } from '../services/GeoCoder'
import { ocrService } from '../services/OcrService'
import { retryAnalysisStage, ignoreAnalysisStage } from '../services/AnalysisService'
import type { AnalysisStage } from '@shared/analysis'
import {
  buildMetadataRows,
  parseMetadata,
  planMetadataImport,
  serializeMetadata,
  type MetadataFormat,
  type MetadataImportStrategy
} from '../services/MetadataTransferService'
import { listZipEntries, listNestedZipEntries, extractZipEntryDataUrl } from '../utils/zipBrowse'
import { uniqueFilePath } from '../utils/screenshotFile'
import { sanitizeFileNameBase } from '@shared/filename'
import { probeImportFiles } from '../utils/importPreflight'
import { sanitizeDragPaths } from '../utils/dragPaths'
import {
  listExternalEditors,
  runExternalEdit,
  type ExternalEditPresetId
} from '../services/ExternalEditService'
import {
  applyCropThumbnail,
  clearCropSidecar,
  clearCropThumbnail as clearCropThumbnailFile,
  readCropSidecar
} from '../services/CropThumbnailService'
import { getReverseSearchEngine, openReverseSearchEngine } from '../utils/reverseSearch'
import {
  isOpenPathAllowed,
  grantScanDir,
  isScanDirAllowed,
  isBundlePath
} from '../utils/pathPolicy'
import { docTextService } from '../services/DocTextService'
import { importEagleIntoLibrary, exportLibraryToEaglePack } from '../services/EagleTransferService'
import { renderOfficePreviewHtml } from '../services/OfficePreviewService'
import { OFFICE_DOC_EXTENSIONS, extensionOf } from '@shared/assetTypes'
import { explainSearchHits } from '../services/searchExplain'
import { importDirectoryTree, SCAN_LIMIT as FOLDER_SCAN_LIMIT } from '../services/ImportFolderTree'
import { MAX_FAILURE_LIST, type ImportDeps, type ScanFailure } from '../services/ImportFolderTree'
import type { ImportAddOptions, ImportDuplicatePolicy, ImportMeta } from '../stores/PhotoDataStore'
import type { ImportFailure, ImportReport } from '@shared/importTypes'
import {
  lockClear,
  lockIsEnabled,
  lockLock,
  lockSetPassword,
  lockVerify
} from '../services/PhotosLockService'

/** I-07：photos 前缀的通道统一挂 schema，避免第三个实参把整段 handler 缩进重排 */
const registerPhotoHandlers = (methods: Parameters<typeof registerPrefixedHandlers>[1]): void =>
  registerPrefixedHandlers('photos', methods, PHOTO_IPC_SCHEMAS)

/** C-15：一次导入的计数与失败清单（主进程侧汇总后回给渲染层） */
interface ImportCounters {
  failures: ImportFailure[]
  skipped: number
  replaced: number
  metadataOnly: number
}

const newImportCounters = (): ImportCounters => ({
  failures: [],
  skipped: 0,
  replaced: 0,
  metadataOnly: 0
})

const pushImportFailure = (counters: ImportCounters, path: string, reason: string): void => {
  if (counters.failures.some((f) => f.path === path && f.reason === reason)) return
  counters.failures.push({ path, reason })
}

const importAddOptions = (
  policy: ImportDuplicatePolicy,
  counters: ImportCounters
): ImportAddOptions => ({
  duplicatePolicy: policy,
  onFailure: (path, reason) => pushImportFailure(counters, path, reason),
  onSkipped: (_path, _reason) => {
    if (policy === 'replace') counters.replaced += 1
    else if (policy === 'metadataOnly') counters.metadataOnly += 1
    else counters.skipped += 1
  }
})

const buildImportReport = (
  photos: Photo[],
  counters: ImportCounters,
  extra: {
    truncated?: boolean
    failedPaths?: ScanFailure[]
    failedDirs?: number
    fileCount?: number
  } = {}
): ImportReport<Photo> => ({
  photos,
  failures: counters.failures,
  skipped: counters.skipped,
  replaced: counters.replaced,
  metadataOnly: counters.metadataOnly,
  truncated: extra.truncated ?? false,
  failedPaths: extra.failedPaths ?? [],
  failedDirs: extra.failedDirs ?? 0,
  fileCount: extra.fileCount ?? photos.length
})

/**
 * C-15：批量写库失败时逐文件重试，隔离出具体坏文件。
 * 批量 200/批事务中途抛错会回滚当前批；逐条重试对已提交项是幂等（addPhoto 命中即返回）。
 */
const safeAddPhotos = (
  store: PhotoDataStore,
  paths: string[],
  metadataMap: Map<string, ImportMeta> | undefined,
  options: ImportAddOptions
): Photo[] => {
  try {
    return store.addPhotos(paths, metadataMap, options)
  } catch (err) {
    const out: Photo[] = []
    for (const p of paths) {
      try {
        out.push(...store.addPhotos([p], metadataMap, options))
      } catch (oneErr) {
        options.onFailure?.(p, `写库失败：${(oneErr as Error).message}`)
      }
    }
    console.error('[photos:import] 批量写库失败，已逐文件重试:', (err as Error).message)
    return out
  }
}

export function registerPhotoIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  photoStore: PhotoDataStore,
  getAssetProcessing: () => AssetProcessingService | null
): void {
  /** 挂载点：只认库里真实存在的文件夹 id，其余（null/坏 id）一律归到侧栏根级 */
  const resolveParentFolder = (raw: unknown): string | null =>
    typeof raw === 'string' && raw && photoFolderRepository.getById(raw) ? raw : null

  /** 目录镜像建夹所需的依赖（ImportFolderTree 服务不直接 import 仓库，方便单测注入） */
  const importDeps = (
    policy: ImportDuplicatePolicy = 'skip',
    counters: ImportCounters = newImportCounters(),
    shouldStop?: () => boolean
  ): ImportDeps<Photo> => {
    const processing = getAssetProcessing()
    const options = importAddOptions(policy, counters)
    return {
      findByName: (parentId: string | null, name: string) =>
        photoFolderRepository.findByName(name, parentId),
      create: (parentId: string | null, name: string) =>
        photoFolderRepository.create(name, parentId).id,
      addFiles: (paths: string[]) => {
        const created = safeAddPhotos(photoStore, paths, undefined, options)
        for (const p of created) processing?.enqueue(p.id)
        return created
      },
      assign: (folderId: string, photoIds: string[]) => {
        photoStore.assignPhotosToFolder(folderId, photoIds)
      },
      remove: (folderId: string) => {
        photoFolderRepository.remove(folderId, false)
      },
      shouldStop
    }
  }

  // 直接映射到数据存储的方法
  registerPhotoHandlers({
    getAll: () => photoStore.getPhotos(),
    // —— 六期：书签收集 / 反地理编码 / 素材库密码锁 ——
    addBookmark: (url: string, title?: string) => addBookmarkService(url, title),
    reverseGeocode: (lat: number, lon: number) => reverseGeocodeService(lat, lon),
    lockIsEnabled: () => lockIsEnabled(),
    lockSetPassword: (password: string, oldPassword?: string) =>
      lockSetPassword(password, oldPassword),
    lockVerify: (password: string) => lockVerify(password),
    lockClear: (password: string) => lockClear(password),
    /** I-01：UI 立即锁定后同步主进程会话态，协议/MCP 随之拒绝 */
    lockLock: () => lockLock(),
    // D-008：右键菜单「在 Finder 显示」（showItemInFolder 自带文件管理器差异处理）
    // 路径白名单：userData/应用目录/已登记库根目录/已入库素材（与 system:openPath 同策略）
    showInFolder: (filePath: string) => {
      if (typeof filePath === 'string' && filePath.length > 0 && isOpenPathAllowed(filePath)) {
        shell.showItemInFolder(filePath)
      }
    },
    // 阶段 5.1：格式预览插件读取文本内容
    // （代码审查 P0-7 收紧：仅限已入库素材路径 + 剔除敏感扩展名 + 512KB 上限）
    readTextFile: async (filePath: string, maxBytes?: number) => {
      // 路径必须是已入库素材，防读取项目 .env / 配置 / 其它资源库文件
      if (!photoStore.getPhotoByPath(filePath)) {
        return { ok: false as const, error: 'not an asset' }
      }
      const ext = (filePath.split('.').pop() ?? '').toLowerCase()
      const TEXT_EXTS = new Set([
        'txt',
        'md',
        'markdown',
        'json',
        'log',
        'css',
        'scss',
        'less',
        'html',
        'htm',
        'xml',
        'yaml',
        'yml',
        'toml',
        'csv',
        'tsv',
        'js',
        'mjs',
        'cjs',
        'ts',
        'jsx',
        'tsx',
        'vue',
        'py',
        'java',
        'c',
        'cpp',
        'h',
        'rs',
        'go',
        'rb',
        'php',
        'sh',
        'svg',
        'gitignore'
      ])
      if (!TEXT_EXTS.has(ext)) return { ok: false as const, error: 'unsupported type' }
      try {
        const st = statSync(filePath)
        // F4：上限 512KB → 1MB（txt/md 预览；超限仍拒绝，防整本日志读入内存）
        if (st.size > 1024 * 1024) return { ok: false as const, error: 'file too large' }
        const content = readFileSync(filePath, 'utf-8')
        // 卡片只要首屏片段：8192 字节左右，避免整份正文跨 IPC 再进 DOM。
        // 按字符截断而不是按字节切 Buffer，避免把 UTF-8 多字节字符劈成替换符。
        if (typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0) {
          return { ok: true as const, content: content.slice(0, Math.min(maxBytes, 1024 * 1024)) }
        }
        return { ok: true as const, content }
      } catch (err) {
        return { ok: false as const, error: sanitizeIpcMessage(err) }
      }
    },
    getByDateSection: () => {
      const photosByDate = photoStore.getPhotosByDateSection()
      const result: { dateSection: string; photos: Photo[] }[] = []
      for (const [dateSection, photos] of photosByDate.entries()) {
        result.push({ dateSection, photos })
      }
      return result.sort((a, b) => b.dateSection.localeCompare(a.dateSection))
    },
    getDateSections: () => photoStore.getDateSections(),
    add: (filePath: string, metadata?: { width?: number; height?: number }) => {
      const photo = photoStore.addPhoto(filePath, metadata)
      getAssetProcessing()?.enqueue(photo.id)
      return photo
    },
    addMultiple: async (
      filePaths: string[],
      metadataMap?: Record<string, { width?: number; height?: number }>,
      duplicatePolicy: ImportDuplicatePolicy = 'skip'
    ): Promise<ImportReport<Photo>> => {
      const map = metadataMap ? new Map(Object.entries(metadataMap)) : undefined
      const counters = newImportCounters()
      const targets = filePaths.filter((p) => !isBundlePath(p))
      const bundles = filePaths.filter((p) => isBundlePath(p))
      const probe = await probeImportFiles(targets)
      for (const f of probe.failures) {
        pushImportFailure(counters, f.path, `文件不可读：${f.reason}`)
      }
      const newPhotos = safeAddPhotos(
        photoStore,
        [...probe.readable, ...bundles],
        map,
        importAddOptions(duplicatePolicy, counters)
      )
      const processing = getAssetProcessing()
      for (const p of newPhotos) processing?.enqueue(p.id)
      return buildImportReport(newPhotos, counters, { fileCount: filePaths.length })
    },
    /** §2.A 拖拽/粘贴入库：与 addMultiple 同一管线（后台缩略图/EXIF）。
     *  拖入目录 = 镜像磁盘层级建夹（Eagle 口径），散装文件与镜像树的根都挂在
     *  parentId（当前文件夹视图）下面，null = 侧栏根级 */
    importPaths: async (
      filePaths: string[],
      parentId?: string | null,
      duplicatePolicy: ImportDuplicatePolicy = 'skip'
    ): Promise<ImportReport<Photo>> => {
      if (!Array.isArray(filePaths)) throw new Error('importPaths: filePaths 必须是数组')
      let cancelRequested = false
      let pauseRequested = false
      let wakePaused: (() => void) | null = null
      const wake = (): void => {
        const resolve = wakePaused
        wakePaused = null
        resolve?.()
      }
      // 暂停只挡在「下一个顶层项」之前；取消会唤醒暂停等待并停止后续扫描/入库。
      const waitIfPaused = async (): Promise<void> => {
        while (pauseRequested && !cancelRequested) {
          await new Promise<void>((resolve) => {
            wakePaused = resolve
          })
        }
      }
      const importTask = taskRegistry.start({
        kind: 'import',
        title: `导入 ${filePaths.length} 项`,
        total: filePaths.length,
        pausable: true,
        cancellable: true
      })
      taskRegistry.setCancelHandler(importTask.id, () => {
        cancelRequested = true
        wake()
      })
      taskRegistry.setPauseHandler(importTask.id, (paused) => {
        pauseRequested = paused
        if (!paused) wake()
      })
      try {
        const under = resolveParentFolder(parentId)
        const counters = newImportCounters()
        const processing = getAssetProcessing()
        const files: string[] = []
        const mirrored: Photo[] = []
        const failedPaths: ScanFailure[] = []
        let truncated = false
        let failedDirs = 0
        let fileCount = 0
        let processed = 0
        for (const p of filePaths) {
          if (cancelRequested) break
          await waitIfPaused()
          if (cancelRequested) break
          processed += 1
          taskRegistry.update(importTask.id, {
            current: processed,
            detail: `已扫描 ${processed}/${filePaths.length}：${String(p).slice(-60)}`
          })
          if (typeof p !== 'string' || !p) {
            console.warn(`[photos:importPaths] 忽略非法路径项:`, JSON.stringify(p))
            pushImportFailure(counters, String(p), '不是有效路径')
            continue
          }
          let st
          try {
            st = await fsPromises.stat(p)
          } catch (err) {
            console.warn(`[photos:importPaths] 跳过不可达路径: ${p} (${(err as Error).message})`)
            pushImportFailure(counters, p, `路径不可达：${(err as Error).message}`)
            continue
          }
          // bundle（.app/.framework/…）按「单个素材项」入库，绝不钻进包里把 Mach-O
          // 和 Info.plist 收成一堆素材——与 PhotoDataStore 的 isBundlePath 放行同源
          if (st.isFile() || (st.isDirectory() && isBundlePath(p))) {
            files.push(p)
          } else if (st.isDirectory()) {
            const r = await importDirectoryTree(
              p,
              under,
              importDeps(duplicatePolicy, counters, () => cancelRequested)
            )
            if (r.truncated) {
              truncated = true
              console.warn(`[photos:importPaths] 目录 ${p} 扫描达上限已截断`)
            }
            failedDirs += r.failedDirs
            for (const f of r.failedPaths) {
              if (failedPaths.length >= MAX_FAILURE_LIST) break
              failedPaths.push(f)
            }
            fileCount += r.fileCount
            mirrored.push(...r.photos)
            if (r.cancelled) break
          } else {
            pushImportFailure(counters, p, '不是可导入的普通文件或目录')
          }
        }
        if (cancelRequested) {
          return buildImportReport(mirrored, counters, {
            truncated,
            failedPaths,
            failedDirs,
            fileCount: fileCount + files.length
          })
        }
        await waitIfPaused()
        if (cancelRequested) {
          return buildImportReport(mirrored, counters, {
            truncated,
            failedPaths,
            failedDirs,
            fileCount: fileCount + files.length
          })
        }
        // B-19：散装文件统一做一次可读性探测（只读卷/UNC/OneDrive 占位/超时），
        // 失败逐条进报告，不阻塞其余文件入库。bundle 是目录，跳过探测。
        const probe = await probeImportFiles(files.filter((p) => !isBundlePath(p)))
        if (cancelRequested) {
          return buildImportReport(mirrored, counters, {
            truncated,
            failedPaths,
            failedDirs,
            fileCount: fileCount + files.length
          })
        }
        const bundles = files.filter((p) => isBundlePath(p))
        for (const f of probe.failures) {
          pushImportFailure(counters, f.path, `文件不可读：${f.reason}`)
        }
        const loose = safeAddPhotos(
          photoStore,
          [...probe.readable, ...bundles],
          undefined,
          importAddOptions(duplicatePolicy, counters)
        )
        for (const p of loose) processing?.enqueue(p.id)
        if (under && loose.length > 0) {
          photoStore.assignPhotosToFolder(
            under,
            loose.map((p) => p.id)
          )
        }
        return buildImportReport([...loose, ...mirrored], counters, {
          truncated,
          failedPaths,
          failedDirs,
          fileCount: fileCount + files.length
        })
      } catch (err) {
        taskRegistry.fail(importTask.id, err instanceof Error ? err.message : String(err))
        throw err
      } finally {
        if (taskRegistry.get(importTask.id)?.status === 'running') {
          taskRegistry.finish(importTask.id)
        }
      }
    },
    /** §2.A ⌘V 粘贴：从系统剪贴板读取文件路径（Electron 44 剪贴板异步化+MIME 化：
     *  文件=uri-list，回退纯文本；旧 NSFilenamesPboardType/public.file-url 同步 API 已移除） */
    getClipboardFiles: async (): Promise<string[]> => {
      const out: string[] = []
      try {
        for (const item of await clipboard.read()) {
          if (!item.types.includes('text/uri-list')) continue
          const list = await ((await item.getType('text/uri-list')) as Blob).text()
          // 与文本回退同一套解析：fileURLToPath 按平台还原（Windows file:///C:/a.png
          // → C:\a.png；直接取 URL.pathname 会得到 /C:/...，existsSync 恒 false）
          for (const p of extractPathsFromText(list, existsSync)) {
            if (!out.includes(p)) out.push(p)
          }
        }
      } catch {
        /* 非 macOS 或无文件时忽略 */
      }
      if (out.length === 0) {
        const txt = await clipboard.readText()
        if (txt) out.push(...extractPathsFromText(txt, existsSync))
      }
      return Array.from(new Set(out))
    },
    /** ⌘V 粘贴内存位图（截图/网页图，无磁盘路径）直接入库：
     *  渲染层把 blob 转 base64 传来，落盘库 clips/ 后走常规管线 */
    importBlob: async (payload: { mime?: string; base64: string }) => {
      const base64 = String(payload?.base64 ?? '')
      const MIME_EXT: Record<string, string> = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/gif': 'gif',
        'image/webp': 'webp',
        'image/bmp': 'bmp',
        'image/avif': 'avif'
      }
      const ext =
        MIME_EXT[
          String(payload?.mime ?? '')
            .split(';')[0]
            .trim()
        ] ?? 'png'
      // 上限先看 base64 长度再解码：否则一张超限图会先在内存里解出完整 Buffer
      if (base64.length > Math.ceil((32 * 1024 * 1024) / 3) * 4) {
        return { ok: false, error: '图像超过 32MB' }
      }
      const buf = Buffer.from(base64, 'base64')
      if (buf.length === 0) return { ok: false, error: '剪贴板里没有图像数据' }
      if (buf.length > 32 * 1024 * 1024) return { ok: false, error: '图像超过 32MB' }
      try {
        const dir = activeSubdir('clips')
        mkdirSync(dir, { recursive: true })
        // 一次粘贴可以带多个 blob：只到毫秒的时间戳会让第二个覆盖第一个，
        // 而 addPhoto 按 file_path 去重 → 界面报「导入 2 个」，库里其实只剩 1 个
        const outPath = uniqueFilePath(dir, `paste-${Date.now()}`, `.${ext}`)
        writeFileSync(outPath, buf)
        const photo = photoStore.addPhoto(outPath)
        getAssetProcessing()?.enqueue(photo.id)
        return { ok: true, photo }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },
    // —— §3 L4 / §2.B 固定入口：未分类 / 最近添加 / 最近查看 ——
    getUnsorted: () => photoStore.getUnsortedPhotos(),
    getRecent: (limit?: number) => photoStore.getRecentPhotos(limit),
    getRecentViewed: (limit?: number) => photoStore.getRecentViewedPhotos(limit),
    setLastViewed: (id: string) => photoStore.setLastViewed(id),
    /** 侧栏固定项计数（全部/未标签/最近查看）：走 SQL 聚合，不吃分页窗口 */
    getSidebarCounts: () => photoStore.sidebarCounts(),
    /**
     * §2.D / B-23 导出/交付包：
     * - original：原文件拷贝，重名自动加序号
     * - web：图片最长边 2048 + WebP q82；非图片原样拷贝
     * - delivery：原图 + manifest.csv/json（交付清单）
     * layout=flat|folder 控制平铺或按素材文件夹分目录；nameMode 控制命名。
     */
    exportSelected: async (
      photoIds: string[],
      opts?: {
        preset?: 'original' | 'web' | 'delivery' | 'gallery'
        layout?: 'flat' | 'folder'
        nameMode?: 'original' | 'sequence' | 'prefix-folder'
        /** M-08：分享画廊的页面级限制（密码/过期/水印），不是文件加密 */
        share?: { password?: string; expiresAt?: number; watermark?: string }
      }
    ): Promise<{
      ok: boolean
      exported: number
      failed: Array<{ id: string; fileName: string; reason: string }>
      dir?: string
      manifest?: string
      error?: string
    }> => {
      if (photoIds.length === 0) {
        return { ok: true, exported: 0, failed: [] }
      }
      const result = await dialog.showOpenDialog({
        title: '导出到…',
        properties: ['openDirectory', 'createDirectory']
      })
      const dir = result.filePaths?.[0]
      if (!dir) return { ok: false, exported: 0, failed: [], error: '已取消' }

      const preset = opts?.preset ?? 'original'
      const layout = opts?.layout ?? 'flat'
      const nameMode = opts?.nameMode ?? 'original'
      const photos = photoStore.getPhotosByIds(photoIds)
      const folderNames = new Map(photoStore.listPhotoFolders().map((f) => [f.id, f.name]))
      const failed: Array<{ id: string; fileName: string; reason: string }> = []
      const manifestRows: Array<Record<string, string | number>> = []
      const galleryItems: GalleryItem[] = []
      let exported = 0
      const sharp = preset === 'web' ? (await import('sharp')).default : null

      for (let i = 0; i < photos.length; i++) {
        const p = photos[i]
        if (!existsSync(p.filePath)) {
          failed.push({ id: p.id, fileName: p.fileName, reason: '源文件不存在' })
          continue
        }
        try {
          const folderName = p.folderId ? (folderNames.get(p.folderId) ?? '') : ''
          const subDir = layout === 'folder' && folderName ? sanitizeFileNameBase(folderName) : ''
          const targetDir = subDir ? join(dir, subDir) : dir
          mkdirSync(targetDir, { recursive: true })

          const ext = extname(p.fileName)
          const rawBase = basename(p.fileName, ext)
          let base = sanitizeFileNameBase(rawBase) || 'file'
          if (nameMode === 'sequence') base = `${String(i + 1).padStart(4, '0')}_${base}`
          else if (nameMode === 'prefix-folder')
            base = `${sanitizeFileNameBase(folderName) || '未分类'}_${base}`

          // web 只压图片；GIF/SVG 等走原样拷贝，避免只导出首帧或栅格化失真
          const compressible =
            preset === 'web' &&
            p.kind === 'image' &&
            /\.(jpe?g|png|webp|avif|heic|heif|bmp|tiff?)$/i.test(ext)
          const outExt = compressible ? '.webp' : ext
          const outPath = uniqueFilePath(targetDir, base, outExt)

          if (compressible && sharp) {
            let pipeline = sharp(p.filePath)
            const meta = await pipeline.metadata()
            if (meta.width && meta.width > 2048) {
              pipeline = pipeline.resize({ width: 2048, withoutEnlargement: true })
            }
            await pipeline.webp({ quality: 82 }).toFile(outPath)
          } else {
            copyFileSync(p.filePath, outPath)
          }
          // M-03/M-05：交付包给每张图写同名 XMP sidecar，Lightroom/Capture One 可带回评分/关键词
          if (preset === 'delivery') {
            try {
              writeXmpSidecar(outPath, {
                fileName: p.fileName,
                rating: p.rating,
                tags: p.tags,
                description: p.description,
                takenAt: p.takenAt
              })
            } catch (sidecarError) {
              log.warn('export', `XMP sidecar failed: ${outPath}`, sidecarError)
            }
          }
          exported += 1
          if (preset === 'gallery') {
            galleryItems.push({
              src: relative(dir, outPath).split(sep).join('/'),
              title: p.fileName,
              description: p.description,
              tags: p.tags
            })
          }
          manifestRows.push({
            id: p.id,
            fileName: p.fileName,
            exportedName: subDir ? `${subDir}/${basename(outPath)}` : basename(outPath),
            folder: folderName,
            width: p.width ?? '',
            height: p.height ?? '',
            fileSize: p.fileSize ?? '',
            rating: p.rating ?? 0,
            tags: (p.tags ?? []).join('; '),
            description: p.description ?? '',
            capturedAt: p.takenAt ? new Date(p.takenAt).toISOString() : ''
          })
        } catch (error) {
          failed.push({
            id: p.id,
            fileName: p.fileName,
            reason: sanitizeIpcMessage(error)
          })
        }
      }

      let manifest: string | undefined
      if (preset === 'delivery' && manifestRows.length > 0) {
        const headers = [
          'id',
          'fileName',
          'exportedName',
          'folder',
          'width',
          'height',
          'fileSize',
          'rating',
          'tags',
          'description',
          'capturedAt'
        ]
        const esc = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`
        const csv =
          '\uFEFF' +
          [headers, ...manifestRows.map((r) => headers.map((h) => r[h] ?? ''))]
            .map((row) => row.map(esc).join(','))
            .join('\r\n')
        const json = JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            preset,
            layout,
            nameMode,
            total: manifestRows.length,
            items: manifestRows
          },
          null,
          2
        )
        writeFileSync(join(dir, 'manifest.csv'), csv, 'utf8')
        writeFileSync(join(dir, 'manifest.json'), json, 'utf8')
        manifest = join(dir, 'manifest.csv')
      }

      // M-08：静态画廊，index.html + 相对路径图片，整个目录可直接分享
      if (preset === 'gallery' && galleryItems.length > 0) {
        const indexPath = join(dir, 'index.html')
        const share = opts?.share
        const password = typeof share?.password === 'string' ? share.password.slice(0, 128) : ''
        const watermark = typeof share?.watermark === 'string' ? share.watermark.slice(0, 80) : ''
        const expiresAt =
          typeof share?.expiresAt === 'number' && Number.isFinite(share.expiresAt)
            ? share.expiresAt
            : undefined
        writeFileSync(
          indexPath,
          buildShareGalleryHtml(galleryItems, {
            title: `Leaf 分享 · ${galleryItems.length} 项`,
            password,
            expiresAt,
            watermark
          }),
          'utf8'
        )
        manifest = indexPath
      }

      return { ok: true, exported, failed, dir, manifest }
    },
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
      switch (req.view) {
        case 'trash':
          // 排序固定 deleted_at DESC（与旧 getRecycleBinPhotos 行为一致）
          where = 'deleted_at IS NOT NULL'
          sort = 'deleted_at'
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
          alias: req.alias
        })
        ranked.items = ranked.items.map((p) => ({ ...p, searchHits: explainSearchHits(p, q) }))
        return ranked
      }
      const page = photoRepository.getPhotosPage({
        where: mergedWhere,
        params: mergedParams,
        sort,
        desc: req.desc ?? true,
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
    // ④-3（Eagle 4 复制菜单扩展）：复制缩略图位图到剪贴板
    copyThumbToClipboard: async (id: string): Promise<boolean> => {
      const photo = photoStore.getPhotoById(id)
      if (!photo) return false
      const p = getThumbnailService().getCachedPath(id, 256)
      if (!p) return false
      const png = readFileSync(p)
      if (png.length === 0) return false
      await clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' })
        })
      ])
      return true
    },
    // ④-3：复制原文件 Base64（5MB 上限，防剪贴板爆炸）
    copyBase64: async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const photo = photoStore.getPhotoById(id)
      if (!photo) return { ok: false, error: '素材不存在' }
      if (photo.fileSize > 5 * 1024 * 1024) return { ok: false, error: '文件超过 5MB' }
      // 文本类素材拒绝 Base64 外传（审查 P2-3）：配合「导入任意路径」能力会构成
      // 任意文件内容回传原语；文本内容走有白名单的 readTextFile
      {
        const ext = (photo.filePath.split('.').pop() ?? '').toLowerCase()
        const TEXT_LIKE = new Set([
          'txt',
          'md',
          'markdown',
          'json',
          'log',
          'css',
          'scss',
          'less',
          'html',
          'htm',
          'xml',
          'yaml',
          'yml',
          'toml',
          'csv',
          'tsv',
          'ini',
          'conf',
          'cfg',
          'sh',
          'bash',
          'zsh',
          'fish',
          'bat',
          'cmd',
          'ps1',
          'py',
          'rb',
          'pl',
          'php',
          'js',
          'mjs',
          'cjs',
          'ts',
          'tsx',
          'jsx',
          'java',
          'kt',
          'swift',
          'go',
          'rs',
          'c',
          'h',
          'cpp',
          'hpp',
          'cs',
          'sql',
          'env',
          'pem',
          'key',
          'pub',
          'gitignore',
          'gitconfig',
          'bashrc',
          'zshrc',
          'profile',
          'htaccess',
          'plist',
          'desktop',
          'service',
          'lock'
        ])
        if (TEXT_LIKE.has(ext) || ext === 'ssh' || photo.filePath.includes('/.ssh/')) {
          return { ok: false, error: '文本/敏感类文件不允许以 Base64 复制' }
        }
      }
      try {
        await clipboard.writeText(readFileSync(photo.filePath).toString('base64'))
        return { ok: true }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },
    // 右键「反向图搜」（对标 Eagle find > reverse）：搜索引擎只认 URL/上传，
    // 所以位图复制进系统剪贴板 + 打开引擎页，用户在页面里 ⌘V 粘贴。
    // 路径只按 id 从库里反查（渲染层传不进任意路径，与 openWithDefault 同一信任模型）；
    // 非图片/文件缺失返回 { ok:false }，异常路径走 registerPrefixedHandlers 的统一脱敏通道。
    reverseImageSearch: async (payload: { id?: unknown; engineId?: unknown }) => {
      const engine = getReverseSearchEngine(payload?.engineId)
      if (!engine) return { ok: false as const, error: '未知的搜索引擎' }
      const photo = photoStore.getPhotoById(String(payload?.id ?? ''))
      if (!photo || photo.kind !== 'image') {
        return { ok: false as const, error: '素材不存在或不是位图' }
      }
      if (!existsSync(photo.filePath)) {
        return { ok: false as const, error: '文件不存在或已被移动' }
      }
      // 原图可能是任意位图格式，统一转 PNG 再进剪贴板（Electron 44 走 MIME）
      let png: Buffer
      try {
        const sharp = (await import('sharp')).default
        png = await sharp(photo.filePath).png().toBuffer()
      } catch {
        // SVG 等矢量 kind 也归 image，但解不出位图，这里兜住
        return { ok: false as const, error: '图片不可读（矢量或已损坏）' }
      }
      await clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' })
        })
      ])
      openReverseSearchEngine(engine.id, (url) => void shell.openExternal(url))
      return { ok: true as const, engine: engine.name }
    },
    /** 在默认应用中打开原文件（仅限已入库素材路径） */
    openWithDefault: (filePath: string): boolean => {
      if (
        typeof filePath === 'string' &&
        existsSync(filePath) &&
        photoStore.getPhotoByPath(filePath)
      ) {
        void shell.openPath(filePath)
        return true
      }
      return false
    },
    /** 创建副本（D-020）：新文件落**库内** images/。
     *  旧实现是同目录写一个「xx 副本.ext」——引用式入库的素材，那个目录就是用户自己的，
     *  等于往他的文件夹里造文件；而且它走 addPhoto（绕过拷贝），新行又指着用户目录。*/
    duplicate: (id: string) => {
      const src = photoStore.getPhotoById(id)
      if (!src || !existsSync(src.filePath)) throw new Error('源文件不存在')
      const ext = extname(src.filePath)
      const base = src.fileName.slice(0, src.fileName.length - ext.length)
      const target = photoStore.copyIntoLibrary(src.filePath, `${base} 副本${ext}`)
      if (!target) throw new Error('拷贝入资源库失败（磁盘空间或权限？）')
      const added = photoStore.addPhotos([target])
      const processing = getAssetProcessing()
      for (const p of added) processing?.enqueue(p.id)
      const out = added[0]
      if (!out) throw new Error('副本入库失败')
      return out
    },
    /** H-12：后台处理队列状态 + 暂停/继续 + 重跑失败 */
    getProcessingState: () => getAssetProcessing()?.getQueueStats() ?? null,
    setProcessingPaused: (paused: boolean) => {
      const processing = getAssetProcessing()
      if (!processing) return false
      if (paused) processing.pause()
      else processing.resume()
      return processing.isPaused()
    },
    retryFailedProcessing: async () => (await getAssetProcessing()?.retryFailed()) ?? 0,
    /** G-08：取消尚未开始的后台处理项（正在跑的会跑完，避免半成品） */
    cancelProcessing: () => getAssetProcessing()?.cancelPending() ?? 0,
    /** F-12：选择任意图片作为自定义缩略图（不入库、不改原图） */
    chooseCustomThumbnail: async (
      id: string
    ): Promise<{ ok: boolean; canceled?: boolean; error?: string }> => {
      if (!photoStore.getPhotoById(id)) return { ok: false, error: '素材不存在' }
      const picked = await showOpenDialogFor(getMainWindow(), {
        title: '选择自定义缩略图',
        properties: ['openFile'],
        filters: [
          { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'tiff'] }
        ]
      })
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true }
      try {
        await getThumbnailService().setCustom(id, picked.filePaths[0])
        // 整图封面覆盖了裁切结果，旧 crop sidecar 必须失效，否则「清除裁切」会误删新封面
        clearCropSidecar(id)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    },
    /** F-12：恢复原图缩略图 */
    clearCustomThumbnail: (id: string): { ok: boolean } => {
      getThumbnailService().clearCustom(id)
      return { ok: true }
    },
    /** F-12：非破坏裁切封面（归一化框 0–1，写 crop sidecar + 重出 custom.jpg） */
    setCropThumbnail: async (
      id: string,
      rect: unknown
    ): Promise<{ ok: boolean; error?: string; rect?: unknown }> => {
      const photo = photoStore.getPhotoById(id)
      if (!photo) return { ok: false, error: '素材不存在' }
      try {
        const result = await applyCropThumbnail(photo, rect)
        return { ok: true, rect: result.rect }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },
    /** F-12：读取裁切 sidecar；没有就返回 null */
    getCropThumbnail: (id: string): unknown => readCropSidecar(id),
    /** F-12：恢复原图 + 删除 crop sidecar */
    clearCropThumbnail: (id: string): { ok: boolean } => {
      clearCropThumbnailFile(id)
      return { ok: true }
    },
    /** E-22：外部 AI 编辑器是否安装（rembg / Real-ESRGAN / IOPaint） */
    listExternalEditors: () => listExternalEditors(),
    /**
     * E-22：跑一次外部 AI 编辑，产物作为**新素材**入库并打「AI编辑」标签，原图不动。
     * 只接受固定预设 id，不接受任意命令/路径。
     */
    runExternalEdit: async (
      id: string,
      preset: string
    ): Promise<{ ok: boolean; error?: string; photoId?: string; outputPath?: string }> => {
      if (preset !== 'rembg' && preset !== 'upscale' && preset !== 'erase')
        return { ok: false, error: '未知的 AI 编辑动作' }
      try {
        const result = await runExternalEdit(id, preset as ExternalEditPresetId)
        const created = photoStore.addPhoto(result.outputPath)
        photoRepository.addTag(created.id, 'AI编辑')
        getAssetProcessing()?.enqueue(created.id)
        return { ok: true, photoId: created.id, outputPath: result.outputPath }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },
    /**
     * round20：替换文件（保留标签/评分/描述/文件夹等所有元数据）。
     * D-020 起的形状：新字节拷进库（images/YYMM），旧文件**只有落在库内才删**。
     * 旧实现是「复制到旧目录 + 无条件 unlink 旧文件」，而引用式入库的素材
     * file_path 就是用户散在自己磁盘上的原件——那等于把用户自己的文件删了。
     */
    replaceFile: async (id: string): Promise<{ ok: boolean; error?: string; photo?: unknown }> => {
      const src = photoStore.getPhotoById(id)
      if (!src) return { ok: false, error: '素材不存在' }
      const win = getMainWindow()
      const result = await showOpenDialogFor(win, {
        title: '选择替换文件',
        properties: ['openFile'],
        message: '选择新文件以替换当前素材（标签和分类将保留）'
      })
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, error: '已取消' }
      }
      const newPath = result.filePaths[0]
      if (!existsSync(newPath)) return { ok: false, error: '文件不存在' }
      try {
        const oldPath = src.filePath
        const target = photoStore.copyIntoLibrary(newPath)
        if (!target) return { ok: false, error: '拷贝入资源库失败（磁盘空间或权限？）' }
        const st = statSync(target)
        const updated = photoStore.replaceFile(id, {
          filePath: target,
          fileName: basename(target),
          fileSize: st.size,
          kind: src.kind
        })
        // 库内的旧副本让位给新的；库外原件一律不碰
        if (photoStore.isInsideLibrary(oldPath) && oldPath !== target && existsSync(oldPath)) {
          try {
            unlinkSync(oldPath)
          } catch {
            /* 忽略删除失败 */
          }
        }
        // 清除旧缩略图缓存并触发处理管线重建
        const thumb = getThumbnailService()
        thumb?.remove(id)
        const processing = getAssetProcessing()
        processing?.enqueue(id)
        return { ok: true, photo: updated }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },
    /** 置顶/取消置顶（004，视图内置顶优先） */
    setPinned: (id: string, pinned: boolean) => photoRepository.setPinned(id, pinned),
    /** 导出文件夹内全部素材到所选目录（R4 导出文件夹） */
    exportFolder: async (folderId: string): Promise<number> => {
      const photos = photoStore.getFolderPhotos(folderId)
      if (photos.length === 0) return 0
      const result = await dialog.showOpenDialog({
        title: '导出文件夹到…',
        properties: ['openDirectory', 'createDirectory']
      })
      const dir = result.filePaths?.[0]
      if (!dir) return 0
      let n = 0
      for (const p of photos) {
        if (existsSync(p.filePath)) {
          try {
            // 重名不覆盖：自动追加序号（file (1).ext），防止覆盖用户目录里的既有文件
            copyFileSync(
              p.filePath,
              uniqueFilePath(dir, basename(p.fileName, extname(p.fileName)), extname(p.fileName))
            )
            n++
          } catch {
            /* 跳过不可读文件 */
          }
        }
      }
      return n
    },
    /**
     * round20：导出选中素材的元数据为 CSV（UTF-8 BOM，Excel 中文兼容）。
     * 列：文件名、标签、评分、描述、注释、来源URL、格式、尺寸、文件大小、添加日期、文件夹
     */
    exportCsv: async (
      photoIds: string[]
    ): Promise<{ ok: boolean; error?: string; count?: number }> => {
      if (photoIds.length === 0) return { ok: false, error: '没有选中素材' }
      const photos = photoIds
        .map((id) => photoStore.getPhotoById(id))
        .filter((p): p is NonNullable<typeof p> => !!p)
      if (photos.length === 0) return { ok: false, error: '素材不存在' }
      const win = getMainWindow()
      const result = await showSaveDialogFor(win, {
        title: '导出 CSV',
        defaultPath: 'leaf-export.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      })
      if (result.canceled || !result.filePath) return { ok: false, error: '已取消' }
      try {
        const escape = (v: string): string => {
          if (v.includes(',') || v.includes('"') || v.includes('\n')) {
            return '"' + v.replace(/"/g, '""') + '"'
          }
          return v
        }
        const fmtDate = (ts?: number): string =>
          ts ? new Date(ts).toISOString().slice(0, 19).replace('T', ' ') : ''
        const folderName = (folderId?: string): string => {
          if (!folderId) return '未分类'
          const f = photoFolderRepository.getById(folderId)
          return f?.name ?? folderId
        }
        const header = [
          '文件名',
          '标签',
          '评分',
          '描述',
          '来源URL',
          '格式',
          '尺寸',
          '文件大小(字节)',
          '添加日期',
          '文件夹'
        ]
        const rows = photos.map((p) => {
          const ext = p.fileName.includes('.') ? (p.fileName.split('.').pop() ?? '') : ''
          const dims = p.width && p.height ? `${p.width}x${p.height}` : ''
          return [
            escape(p.fileName),
            escape(p.tags.join('; ')),
            String(p.rating),
            escape(p.description ?? ''),
            escape(p.sourceUrl ?? ''),
            ext,
            dims,
            String(p.fileSize),
            fmtDate(p.importedAt),
            escape(folderName(p.folderId))
          ].join(',')
        })
        // UTF-8 BOM + 表头 + 数据行
        const csv = '\uFEFF' + header.join(',') + '\n' + rows.join('\n') + '\n'
        writeFileSync(result.filePath, csv, 'utf-8')
        return { ok: true, count: photos.length }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },

    // —— M-04：元数据清单导出/导入（不搬文件，只搬可匹配元数据） ——
    exportMetadata: async (opts?: {
      format?: MetadataFormat
      scope?: 'all' | 'selected'
      ids?: string[]
    }): Promise<{ ok: boolean; count?: number; path?: string; error?: string }> => {
      const format = opts?.format === 'json' ? 'json' : 'csv'
      const scope = opts?.scope === 'selected' ? 'selected' : 'all'
      const photos =
        scope === 'selected' ? photoStore.getPhotosByIds(opts?.ids ?? []) : photoStore.getPhotos()
      if (photos.length === 0) return { ok: false, error: '没有可导出的素材' }
      const win = getMainWindow()
      const stamp = new Date().toISOString().slice(0, 10)
      const result = await showSaveDialogFor(win, {
        title: `导出元数据清单（${format.toUpperCase()}）`,
        defaultPath: `leaf-metadata-${stamp}.${format}`,
        filters: [
          {
            name: format === 'json' ? 'JSON' : 'CSV',
            extensions: [format]
          }
        ]
      })
      if (result.canceled || !result.filePath) return { ok: false, error: '已取消' }
      try {
        const folders = new Map(photoStore.listPhotoFolders().map((f) => [f.id, f.name]))
        const rows = buildMetadataRows(photos, folders)
        writeFileSync(result.filePath, serializeMetadata(rows, format), 'utf8')
        return { ok: true, count: rows.length, path: result.filePath }
      } catch (err) {
        return { ok: false, error: sanitizeIpcMessage(err) }
      }
    },

    importMetadata: async (): Promise<{
      ok: boolean
      canceled?: boolean
      error?: string
      strategy?: MetadataImportStrategy
      summary?: {
        total: number
        updated: number
        unmatched: number
        ambiguous: number
        invalid: number
        fieldErrors: number
        failed: Array<{ row: number; reason: string }>
      }
    }> => {
      const win = getMainWindow()
      const picked = await showOpenDialogFor(win, {
        title: '导入元数据清单',
        properties: ['openFile'],
        filters: [{ name: '元数据清单', extensions: ['csv', 'json'] }]
      })
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true }
      const filePath = picked.filePaths[0]
      const format: MetadataFormat = filePath.toLowerCase().endsWith('.json') ? 'json' : 'csv'
      let rows
      try {
        rows = parseMetadata(readFileSync(filePath, 'utf8'), format)
      } catch (err) {
        return { ok: false, error: `清单解析失败：${sanitizeIpcMessage(err)}` }
      }
      if (rows.length === 0) return { ok: false, error: '清单没有数据行' }

      const photos = photoStore.getPhotos()
      const overwritePlan = planMetadataImport(rows, photos, 'overwrite')
      const fillPlan = planMetadataImport(rows, photos, 'fill-empty')
      const confirm = await (win
        ? dialog.showMessageBox(win, {
            type: 'question',
            message: '导入元数据清单',
            detail:
              `共 ${rows.length} 行，可匹配 ${overwritePlan.items.length} 个素材` +
              `（其中仅补空值会改 ${fillPlan.items.length} 个）。` +
              `\n未匹配 ${overwritePlan.unmatched.length} 行，同名歧义 ${overwritePlan.ambiguous.length} 行，` +
              `无效 ${overwritePlan.invalid.length} 行。` +
              `\n\n只更新评分/收藏/描述/标签，不新建素材、不移动文件夹。`,
            buttons: ['覆盖清单值', '只补空值', '取消'],
            defaultId: 0,
            cancelId: 2,
            noLink: true
          })
        : dialog.showMessageBox({
            type: 'question',
            message: '导入元数据清单',
            detail: `共 ${rows.length} 行，可匹配 ${overwritePlan.items.length} 个素材。`,
            buttons: ['覆盖清单值', '只补空值', '取消'],
            defaultId: 0,
            cancelId: 2,
            noLink: true
          }))
      if (confirm.response === 2) return { ok: false, canceled: true }
      const strategy: MetadataImportStrategy = confirm.response === 1 ? 'fill-empty' : 'overwrite'
      const plan = strategy === 'fill-empty' ? fillPlan : overwritePlan

      let updated = 0
      const failed: Array<{ row: number; reason: string }> = []
      for (const item of plan.items) {
        try {
          const updates: Partial<Photo> = {}
          if (item.patch.rating !== undefined) updates.rating = item.patch.rating
          if (item.patch.isFavorite !== undefined) updates.isFavorite = item.patch.isFavorite
          if (item.patch.description !== undefined) updates.description = item.patch.description
          if (Object.keys(updates).length > 0) photoStore.updatePhotos([item.photo.id], updates)
          if (item.patch.tags !== undefined) photoRepository.setTags(item.photo.id, item.patch.tags)
          updated += 1
        } catch (err) {
          failed.push({ row: updated + failed.length + 1, reason: sanitizeIpcMessage(err) })
        }
      }
      log.info(
        'photos',
        `metadata import ${filePath}: ${updated}/${rows.length} updated (${strategy})`
      )
      return {
        ok: true,
        strategy,
        summary: {
          total: rows.length,
          updated,
          unmatched: plan.unmatched.length,
          ambiguous: plan.ambiguous.length,
          invalid: plan.invalid.length,
          fieldErrors: plan.fieldErrors.length,
          failed
        }
      }
    },

    // —— 字体元数据（fontkit 读 name 表）——
    /** F-05：系统已安装字体族；首次调用扫常见字体目录，之后缓存 10 分钟 */
    installedFontFamilies: () => listInstalledFontFamilies(),
    fontInfo: (
      filePath: string
    ): {
      familyName: string
      subfamilyName: string
      fullName: string
      variationAxes: Array<{ tag: string; name: string; min: number; default: number; max: number }>
    } | null => {
      // 仅允许已入库素材路径（与 readTextFile 同一约束），防任意文件解析。
      // 含软删行：回收站里的字体也要能看名字（21:22 产物原本就是 IncludingDeleted）
      if (!photoStore.getPhotoByPathIncludingDeleted(filePath)) return null
      try {
        const opened = fontkit.openSync(filePath)
        // .ttc 集合取第一个字体
        const font = 'fonts' in opened ? opened.fonts[0] : opened
        if (!font?.familyName) return null
        const variationAxes = normalizeVariationAxes(font.variationAxes)
        return {
          familyName: font.familyName,
          subfamilyName: font.subfamilyName ?? '',
          fullName: font.fullName ?? font.familyName,
          variationAxes
        }
      } catch (err) {
        console.error('[photos:fontInfo] parse failed:', filePath, err)
        return null
      }
    },
    /** 字形覆盖检查（Eagle「已安装/未安装」那一档的本地半区）：
     *  不走「渲染再量像素」那套：Chromium 按**字符**做字体回退，
     *  缺字形的字符会被系统里别的字体画出来，像素永远有墨——实测 Arial 的 2000 个
     *  常用汉字只报「缺 1 字」，检测形同虚设。 */
    fontGlyphs: (filePath: string, codePoints: number[]) => {
      if (typeof filePath !== 'string' || !photoStore.getPhotoByPathIncludingDeleted(filePath)) {
        return { ok: false as const, error: '素材未入库' }
      }
      if (
        !Array.isArray(codePoints) ||
        codePoints.length === 0 ||
        codePoints.length > 8192 ||
        !codePoints.every((cp) => Number.isInteger(cp) && cp >= 0 && cp <= 1114111)
      ) {
        return { ok: false as const, error: 'codePoints 需为 1-8192 个合法码点' }
      }
      try {
        const opened = fontkit.openSync(filePath)
        const font = 'fonts' in opened ? opened.fonts[0] : opened
        if (!font || typeof font.hasGlyphForCodePoint !== 'function') {
          return { ok: false as const, error: '该字体没有可查的 cmap' }
        }
        const missing = codePoints.filter((cp) => !font.hasGlyphForCodePoint(cp))
        return { ok: true as const, missing }
      } catch (err) {
        return { ok: false as const, error: sanitizeIpcMessage(err) }
      }
    }
  })

  // C-02：批量收藏（独立通道：需要逐条进度与取消，不走 registerPhotoHandlers 的一元映射）
  let bookmarkBatchCancelled = false
  ipcMain.handle('photos:addBookmarksBatch', async (event, raw: unknown) => {
    bookmarkBatchCancelled = false
    const text = String(raw ?? '')
    return addBookmarksBatch(
      text,
      (p) => {
        if (!event.sender.isDestroyed()) event.sender.send('photos:bookmarkBatchProgress', p)
      },
      () => bookmarkBatchCancelled
    )
  })
  ipcMain.handle('photos:cancelBookmarkBatch', () => {
    bookmarkBatchCancelled = true
    return true
  })

  /**
   * B-24：原生文件拖出（Alt+拖动）。HTML5 `text/uri-list` 在部分应用（微信/Figma）不认，
   * 这里用 Electron `webContents.startDrag` 交 CF_HDROP / macOS promise 给系统。
   * 只放行库内已登记文件，避免渲染层借拖拽读任意路径。
   */
  ipcMain.removeHandler('photos:startDrag')
  ipcMain.handle('photos:startDrag', (event, filePaths: unknown): boolean => {
    const paths = sanitizeDragPaths(
      filePaths,
      existsSync,
      (p) => !!photoStore.getPhotoByPath(p),
      20
    )
    if (paths.length === 0) return false
    const first = photoStore.getPhotoByPath(paths[0])
    let icon = nativeImage.createEmpty()
    if (first) {
      const thumb = getThumbnailService()?.getCachedPath(first.id, 256)
      if (thumb) {
        const img = nativeImage.createFromPath(thumb)
        if (!img.isEmpty()) icon = img.resize({ width: 64, height: 64 })
      }
    }
    try {
      event.sender.startDrag({ file: paths[0], files: paths, icon })
      return true
    } catch (err) {
      log.warn('photos', `startDrag failed: ${sanitizeIpcMessage(err)}`)
      return false
    }
  })

  // 选择文件夹
  ipcMain.handle('photos:selectFolder', async () => {
    const win = getMainWindow()
    const options: OpenDialogOptions = {
      properties: ['openDirectory']
    }
    const result = await showOpenDialogFor(win, options)
    if (result.canceled) {
      return []
    }
    // 登记进目录扫描白名单：后续 importFolderTree / watched:add 只放行
    // 用户在对话框里选过的目录（审查 P2-2）
    for (const dir of result.filePaths) grantScanDir(dir)
    return result.filePaths
  })

  // 选择 Eagle pack（M-02）
  ipcMain.handle('photos:selectEaglePack', async () => {
    const win = getMainWindow()
    const result = await showOpenDialogFor(win, {
      properties: ['openFile'],
      filters: [{ name: 'Eagle Pack', extensions: ['eaglepack'] }]
    })
    return result.canceled ? [] : result.filePaths
  })

  // 选择多个图片文件
  ipcMain.handle('photos:selectFiles', async () => {
    const win = getMainWindow()
    const options: OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Images',
          extensions: [
            'jpg',
            'jpeg',
            'png',
            'gif',
            'bmp',
            'webp',
            'svg',
            'heic',
            'heif',
            'avif',
            'psd',
            'ai',
            'tif',
            'tiff',
            'pdf',
            'mp4',
            'mov',
            'webm',
            'm4v',
            'mkv',
            'avi',
            'mp3',
            'wav',
            'aac',
            'flac',
            'm4a',
            'ogg',
            'ttf',
            'otf',
            'woff',
            'woff2',
            'ttc'
          ]
        }
      ]
    }
    const result = await showOpenDialogFor(win, options)
    if (result.canceled) {
      return []
    }
    return result.filePaths
  })

  /** 「导入文件夹」：镜像磁盘层级建夹入库（Eagle 口径）。
   *  目录白名单：只放行用户对话框选过的目录 / userData / 已登记库根 */
  ipcMain.handle(
    'photos:importFolderTree',
    async (
      _event,
      folderPath: string,
      parentId?: string | null,
      duplicatePolicy: ImportDuplicatePolicy = 'skip'
    ) => {
      if (typeof folderPath !== 'string' || !folderPath || !isScanDirAllowed(folderPath)) {
        throw new Error('目录不在允许扫描的白名单内（请通过「选择文件夹」对话框选取）')
      }
      const counters = newImportCounters()
      const r = await importDirectoryTree(
        folderPath,
        resolveParentFolder(parentId),
        importDeps(duplicatePolicy, counters)
      )
      if (r.truncated) {
        console.warn(
          `[photos:importFolderTree] 扫描达到上限 ${FOLDER_SCAN_LIMIT}，已截断（目录可能远大于此）`
        )
      }
      if (r.failedDirs > 0) {
        console.warn(`[photos:importFolderTree] ${r.failedDirs} 个子目录读取失败（可能未授权）`)
      }
      return {
        ...buildImportReport(r.photos, counters, {
          truncated: r.truncated,
          failedPaths: r.failedPaths,
          failedDirs: r.failedDirs,
          fileCount: r.fileCount
        }),
        folders: r.folders
      }
    }
  )

  /**
   * M-02：导入 Eagle `.library` 或 `.eaglepack`。
   * 路径由渲染层通过系统对话框取得（也允许测试直接传临时目录）；目录会登记
   * 扫描白名单，后续缩略图/正文抽取才能读到它。
   */
  ipcMain.handle(
    'photos:importEagle',
    async (
      _event,
      eaglePath: string,
      parentId?: string | null,
      conflict: 'skip' | 'update' = 'skip'
    ) => {
      if (typeof eaglePath !== 'string' || !eaglePath) throw new Error('缺少 Eagle 库路径')
      const granted = eaglePath.toLowerCase().endsWith('.eaglepack')
        ? eaglePath
        : (() => {
            grantScanDir(eaglePath)
            return eaglePath
          })()
      const result = await importEagleIntoLibrary(
        granted,
        resolveParentFolder(parentId),
        conflict === 'update' ? 'update' : 'skip'
      )
      return result
    }
  )

  /** M-01：导出整库为 `.eaglepack`。includeOriginals=false 只出清单。 */
  ipcMain.handle(
    'photos:exportEagle',
    async (_event, opts?: { includeOriginals?: boolean; photoIds?: string[] }) => {
      const win = getMainWindow()
      const picked = await showSaveDialogFor(win, {
        title: '导出 Eagle 包',
        defaultPath: `leaf-${new Date().toISOString().slice(0, 10)}.eaglepack`,
        filters: [{ name: 'Eagle Pack', extensions: ['eaglepack'] }]
      })
      if (picked.canceled || !picked.filePath) return { canceled: true as const }
      const stats = await exportLibraryToEaglePack(picked.filePath, {
        includeOriginals: opts?.includeOriginals !== false,
        photoIds: Array.isArray(opts?.photoIds) ? opts.photoIds : undefined
      })
      return { canceled: false as const, path: picked.filePath, ...stats }
    }
  )
}
