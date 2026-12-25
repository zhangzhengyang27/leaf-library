import { existsSync } from 'fs'
import { ipcMain, nativeImage } from 'electron'
import type { BrowserWindow, OpenDialogOptions } from 'electron'
import { showOpenDialogFor, showSaveDialogFor } from '../modules/dialogs'
import { sanitizeIpcMessage } from './utils'
import { log } from '../services/LogService'
import { addBookmarksBatch } from '../services/BookmarkService'
import { getThumbnailService } from '../services/ThumbnailService'
import { sanitizeDragPaths } from '../utils/dragPaths'
import { grantScanDir, isScanDirAllowed } from '../utils/pathPolicy'
import { importEagleIntoLibrary, exportLibraryToEaglePack } from '../services/EagleTransferService'
import { importDirectoryTree, SCAN_LIMIT as FOLDER_SCAN_LIMIT } from '../services/ImportFolderTree'
import type { ImportDuplicatePolicy, Photo, PhotoDataStore } from '../stores/PhotoDataStore'
import type { ImportReport } from '@shared/importTypes'
import type { ImportCounters } from './photos'
import type { ImportDeps, ScanFailure } from '../services/ImportFolderTree'

import { safeHandle } from '../ipc/utils'
export interface PhotoFileIpcDeps {
  getMainWindow: () => BrowserWindow | null
  photoStore: PhotoDataStore
  resolveParentFolder: (raw: unknown) => string | null
  importDeps: (
    policy?: ImportDuplicatePolicy,
    counters?: ImportCounters,
    shouldStop?: () => boolean
  ) => ImportDeps<Photo>
  newImportCounters: () => ImportCounters
  buildImportReport: (
    photos: Photo[],
    counters: ImportCounters,
    extra?: {
      truncated?: boolean
      failedPaths?: ScanFailure[]
      failedDirs?: number
      fileCount?: number
    }
  ) => ImportReport<Photo>
}

export function registerPhotoFileIpc(deps: PhotoFileIpcDeps): void {
  const {
    getMainWindow,
    photoStore,
    resolveParentFolder,
    importDeps,
    newImportCounters,
    buildImportReport
  } = deps

  // C-02：批量收藏（独立通道：需要逐条进度与取消，不走 registerPhotoHandlers 的一元映射）
  let bookmarkBatchCancelled = false
  safeHandle('photos:addBookmarksBatch', async (event, raw: unknown) => {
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
  safeHandle('photos:cancelBookmarkBatch', () => {
    bookmarkBatchCancelled = true
    return true
  })

  /**
   * B-24：原生文件拖出（Alt+拖动）。HTML5 `text/uri-list` 在部分应用（微信/Figma）不认，
   * 这里用 Electron `webContents.startDrag` 交 CF_HDROP / macOS promise 给系统。
   * 只放行库内已登记文件，避免渲染层借拖拽读任意路径。
   */
  ipcMain.removeHandler('photos:startDrag')
  safeHandle('photos:startDrag', (event, filePaths: unknown): boolean => {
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
  safeHandle('photos:selectFolder', async () => {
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
  safeHandle('photos:selectEaglePack', async () => {
    const win = getMainWindow()
    const result = await showOpenDialogFor(win, {
      properties: ['openFile'],
      filters: [{ name: 'Eagle Pack', extensions: ['eaglepack'] }]
    })
    if (result.canceled) return []
    // 审查 2026-12-17：与 selectFolder 一致登记白名单，importEagle 会校验
    for (const file of result.filePaths) grantScanDir(file)
    return result.filePaths
  })

  // 选择多个图片文件
  safeHandle('photos:selectFiles', async () => {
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
  safeHandle(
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
   * 路径由渲染层通过系统对话框取得（也允许测试直接传临时目录）。
   * 导入会拷贝进当前库（D-020），不再把素材引用留在 Eagle 目录/临时解包目录里。
   */
  safeHandle(
    'photos:importEagle',
    async (
      _event,
      eaglePath: string,
      parentId?: string | null,
      conflict: 'skip' | 'update' = 'skip'
    ) => {
      if (typeof eaglePath !== 'string' || !eaglePath) throw new Error('缺少 Eagle 库路径')
      // 审查 2026-12-17：与 importFolderTree 同口径的目录白名单——此前只判非空，
      // 渲染层可指定任意目录让主进程递归读取并把文件拷入库
      if (!isScanDirAllowed(eaglePath)) {
        throw new Error('目录不在允许扫描的白名单内（请通过「选择文件夹」对话框选取）')
      }
      const result = await importEagleIntoLibrary(
        eaglePath,
        resolveParentFolder(parentId),
        conflict === 'update' ? 'update' : 'skip'
      )
      return result
    }
  )

  /** M-01：导出整库为 `.eaglepack`。includeOriginals=false 只出清单。 */
  safeHandle(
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
