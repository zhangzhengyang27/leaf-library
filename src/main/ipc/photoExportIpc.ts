/**
 * photos IPC · 导出/交付包/元数据清单导出导入。
 * 从 ipc/photos.ts 拆出，由 createPhotoExportIpc 装配回 registerPhotoIpcHandlers。
 */
import { extname, join, basename, relative, sep } from 'path'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import type { BrowserWindow } from 'electron'
import { showMessageBoxFor, showOpenDialogFor, showSaveDialogFor } from '../modules/dialogs'
import { database } from '../db/database'
import { sanitizeIpcMessage } from './utils'
import { log } from '../services/LogService'
import { PhotoDataStore, type Photo } from '../stores/PhotoDataStore'
import { photoRepository, photoFolderRepository } from '../db/repos'
import { writeXmpSidecar } from '../services/xmpSidecar'
import { buildShareGalleryHtml, type GalleryItem } from '../utils/shareGallery'
import { uniqueFilePath } from '../utils/screenshotFile'
import { sanitizeFileNameBase } from '@shared/filename'
import { csvCell } from '@shared/csv'
import {
  buildMetadataRows,
  parseMetadata,
  planMetadataImport,
  serializeMetadata,
  type MetadataFormat,
  type MetadataImportStrategy
} from '../services/MetadataTransferService'

/* eslint-disable @typescript-eslint/no-explicit-any */
type HandlerMap = Record<string, (...args: any[]) => any | Promise<any>>

export function createPhotoExportIpc(deps: {
  getMainWindow: () => BrowserWindow | null
  photoStore: PhotoDataStore
}): HandlerMap {
  const { getMainWindow, photoStore } = deps
  return {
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
      const result = await showOpenDialogFor(getMainWindow(), {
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
        const csv =
          '\uFEFF' +
          [headers, ...manifestRows.map((r) => headers.map((h) => r[h] ?? ''))]
            .map((row) => row.map(csvCell).join(','))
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
    exportFolder: async (folderId: string): Promise<number> => {
      const photos = photoStore.getFolderPhotos(folderId)
      if (photos.length === 0) return 0
      const result = await showOpenDialogFor(getMainWindow(), {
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
            p.fileName,
            p.tags.join('; '),
            String(p.rating),
            p.description ?? '',
            p.sourceUrl ?? '',
            ext,
            dims,
            String(p.fileSize),
            fmtDate(p.importedAt),
            folderName(p.folderId)
          ]
            .map(csvCell)
            .join(',')
        })
        // UTF-8 BOM + 表头 + 数据行
        const csv = '\uFEFF' + header.map(csvCell).join(',') + '\r\n' + rows.join('\r\n') + '\r\n'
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
      const confirm = await showMessageBoxFor(win, {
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
      if (confirm.response === 2) return { ok: false, canceled: true }
      const strategy: MetadataImportStrategy = confirm.response === 1 ? 'fill-empty' : 'overwrite'
      const plan = strategy === 'fill-empty' ? fillPlan : overwritePlan

      let updated = 0
      const failed: Array<{ row: number; reason: string }> = []
      // 审查 2026-12-17 P2：逐行各自提交（updatePhotos + setTags 各一次事务），上千行清单
      // 要上千次 fsync；整批包进一个事务，内层 transaction 自动降为 SAVEPOINT，
      // 单行失败仍照旧记入 failed 不中断其余行。
      const applyPlan = database.handle.transaction(() => {
        for (const item of plan.items) {
          try {
            const updates: Partial<Photo> = {}
            if (item.patch.rating !== undefined) updates.rating = item.patch.rating
            if (item.patch.isFavorite !== undefined) updates.isFavorite = item.patch.isFavorite
            if (item.patch.description !== undefined) updates.description = item.patch.description
            if (Object.keys(updates).length > 0) photoStore.updatePhotos([item.photo.id], updates)
            if (item.patch.tags !== undefined)
              photoRepository.setTags(item.photo.id, item.patch.tags)
            updated += 1
          } catch (err) {
            failed.push({ row: updated + failed.length + 1, reason: sanitizeIpcMessage(err) })
          }
        }
      })
      applyPlan()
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
    }
  }
}
