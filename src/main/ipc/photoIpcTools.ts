/**
 * photos:* IPC 分片 C：剪贴板位图/文本、反向图搜、打开方式、副本/替换文件、处理队列、
 * 自定义缩略图/裁切、外部 AI 编辑与字体元数据。
 */
import { existsSync, readFileSync, statSync, unlinkSync } from 'fs'
import { basename, extname } from 'path'
import { ClipboardItem, clipboard, shell, type BrowserWindow } from 'electron'
import { sanitizeIpcMessage } from './utils'
import { PhotoDataStore } from '../stores/PhotoDataStore'
import { photoRepository } from '../db/repos'
import { getThumbnailService } from '../services/ThumbnailService'
import { listInstalledFontFamilies } from '../services/systemFonts'
import { normalizeVariationAxes } from '../utils/fontMeta'
import { getReverseSearchEngine, openReverseSearchEngine } from '../utils/reverseSearch'
import { showOpenDialogFor } from '../modules/dialogs'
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
import fontkit from 'fontkit'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import type { PhotoHandlerMap } from './photoIpcCommon'

export interface PhotoIpcToolsDeps {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
  getMainWindow: () => BrowserWindow | null
}

export function createPhotoIpcTools(deps: PhotoIpcToolsDeps): PhotoHandlerMap {
  const { photoStore, getAssetProcessing, getMainWindow } = deps
  return {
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
    clearCustomThumbnail: async (id: string): Promise<{ ok: boolean }> => {
      await getThumbnailService().clearCustom(id)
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
    clearCropThumbnail: async (id: string): Promise<{ ok: boolean }> => {
      await clearCropThumbnailFile(id)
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
    },
  }
}
