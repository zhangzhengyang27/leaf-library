/**
 * M-01 / M-02 的 Electron 侧接线：把 EagleTransfer 的纯逻辑接到当前库的仓库上。
 * 放在独立文件里，EagleTransfer 保持可单测、不依赖全局 database。
 */
import { stat } from 'fs/promises'
import { basename } from 'path'
import { photoRepository } from '../db/repos/PhotoRepository'
import { photoFolderRepository } from '../db/repos/PhotoFolderRepository'
import { photoAnnotationRepository } from '../db/repos/PhotoAnnotationRepository'
import { photoStore } from '../stores'
import { getAssetProcessingRef } from './assetProcessingRef'
import type { Photo } from '../db/repos/PhotoRepository'
import {
  exportEaglePack,
  importEagleLibrary,
  readEagleLibrary,
  type EagleImportStats,
  type EagleLibrary
} from './EagleTransfer'

export async function importEagleIntoLibrary(
  path: string,
  parentId: string | null,
  conflict: 'skip' | 'update' = 'skip'
): Promise<EagleImportStats> {
  const lib: EagleLibrary = await readEagleLibrary(path)
  const importedIds: string[] = []
  try {
    const stats = await importEagleLibrary(
      lib,
      {
        findFolder: (parent, name) => photoFolderRepository.findByName(name, parent),
        createFolder: (parent, name) => photoFolderRepository.create(name, parent).id,
        addPhoto: (filePath, meta) => {
          // 先认「已导入」：.library 的源路径固定，重导同一库时按 source_path 命中；
          // 命中后不再拷贝，由 conflict=skip/update 决定跳过或回填标签评分
          const known =
            photoRepository.getPhotoByPathIncludingDeleted(filePath) ??
            photoRepository.getPhotoBySourcePathIncludingDeleted(filePath)
          if (known) return { photo: known, isNew: false }
          // D-020：Eagle 导入也要拷贝入库（.eaglepack 的解包目录导入完即被清理，
          // 直接引用源路径会全部断链；.library 也不能钉在库外目录上）
          const metaMap = new Map([[filePath, { ...meta, fsCreatedAt: meta.createdAt }]])
          const [photo] = photoStore.addPhotos([filePath], metaMap, { duplicatePolicy: 'skip' })
          if (!photo) {
            const raced =
              photoRepository.getPhotoByPathIncludingDeleted(filePath) ??
              photoRepository.getPhotoBySourcePathIncludingDeleted(filePath)
            if (raced) return { photo: raced, isNew: false }
            throw new Error(`素材复制入库失败：${basename(filePath)}`)
          }
          importedIds.push(photo.id)
          return { photo, isNew: true }
        },
        setTags: (id, tags) => {
          photoRepository.setTags(id, tags)
        },
        setRating: (id, rating) => {
          photoRepository.setRating(id, rating)
        },
        assignFolder: (folderId, photoId) => {
          photoFolderRepository.assignPhotos(folderId, [photoId])
        },
        addAnnotation: (photoId, ann) => {
          const input: Record<string, unknown> = { body: ann.body }
          if (ann.rect) Object.assign(input, ann.rect)
          if (ann.atMs !== undefined) input.atMs = ann.atMs
          photoAnnotationRepository.create(photoId, input)
        }
      },
      { conflict, parentId }
    )
    // 拷贝入库后的素材要走正常处理管线（缩略图/EXIF/色板/检索），否则卡片只会是占位
    const processing = getAssetProcessingRef()
    for (const id of importedIds) processing?.enqueue(id)
    return stats
  } finally {
    await lib.cleanup?.()
  }
}

export async function exportLibraryToEaglePack(
  outPath: string,
  opts: { includeOriginals?: boolean; photoIds?: string[] } = {}
): Promise<{
  photos: number
  filesWritten: number
  bytes: number
  skippedMissing: number
}> {
  let photos: Photo[] = photoRepository.getAll()
  if (opts.photoIds?.length) {
    const wanted = new Set(opts.photoIds)
    photos = photos.filter((p) => wanted.has(p.id))
  }
  photos = photos.map((p) => {
    const annotations = photoAnnotationRepository.listByPhotoId(p.id)
    return annotations.length ? ({ ...p, annotations } as Photo) : p
  })
  const folders = photoFolderRepository.list()
  const result = await exportEaglePack(photos, folders, {
    outPath,
    includeOriginals: opts.includeOriginals,
    photos,
    folders
  })
  // 写盘后校验：至少 metadata.json 存在，避免静默产出 0 字节包
  const st = await stat(outPath)
  if (!st.size) throw new Error('eaglepack 写入为空')
  return result
}
