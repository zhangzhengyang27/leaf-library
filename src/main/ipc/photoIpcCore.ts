/**
 * photos:* IPC 分片 A：书签/锁、文本读取、导入（路径/剪贴板/位图）、固定入口与导出。
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  promises as fsPromises
} from 'fs'
import { clipboard, shell } from 'electron'
import { extractPathsFromText } from '../utils/clipboardPaths'
import { activeSubdir } from '../modules/libraryRegistry'
import { uniqueFilePath } from '../utils/screenshotFile'
import { sanitizeIpcMessage } from './utils'
import { createPhotoExportIpc } from './photoExportIpc'
import { taskRegistry } from '../services/TaskRegistry'
import { PhotoDataStore, type Photo, type ImportDuplicatePolicy } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import { addBookmark as addBookmarkService } from '../services/BookmarkService'
import { reverseGeocode as reverseGeocodeService } from '../services/GeoCoder'
import { probeImportFiles } from '../utils/importPreflight'
import {
  lockClear,
  lockIsEnabled,
  lockLock,
  lockSetPassword,
  lockVerify
} from '../services/PhotosLockService'
import { getTouchIdStatus, setTouchIdEnabled, unlockWithTouchId } from '../modules/touchId'
import { isBundlePath, isOpenPathAllowed } from '../utils/pathPolicy'
import {
  importDirectoryTree,
  MAX_FAILURE_LIST,
  type ScanFailure
} from '../services/ImportFolderTree'
import type { ImportReport } from '@shared/importTypes'
import {
  buildImportReport,
  importAddOptions,
  newImportCounters,
  pushImportFailure,
  safeAddPhotos,
  type ImportDepsFactory,
  type PhotoHandlerMap
} from './photoIpcCommon'
import type { BrowserWindow } from 'electron'

export interface PhotoIpcCoreDeps {
  getMainWindow: () => BrowserWindow | null
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
  resolveParentFolder: (raw: unknown) => string | null
  importDeps: ImportDepsFactory
}

export function createPhotoIpcCore(deps: PhotoIpcCoreDeps): PhotoHandlerMap {
  const { getMainWindow, photoStore, getAssetProcessing, resolveParentFolder, importDeps } = deps
  return {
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
    /** Touch ID 解锁（仅 macOS；其他平台返回 unsupported 供 UI 降级） */
    lockTouchIdStatus: () => getTouchIdStatus(),
    lockTouchIdSetEnabled: (enabled: boolean) => setTouchIdEnabled(enabled),
    lockTouchIdUnlock: () => unlockWithTouchId(),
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
    ...createPhotoExportIpc({ getMainWindow, photoStore })
  }
}
