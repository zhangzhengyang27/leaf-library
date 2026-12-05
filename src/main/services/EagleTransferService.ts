/**
 * M-01 / M-02 的 Electron 侧接线：把 EagleTransfer 的纯逻辑接到当前库的仓库上。
 * 放在独立文件里，EagleTransfer 保持可单测、不依赖全局 database。
 */
import { stat } from 'fs/promises'
import { photoRepository } from '../db/repos/PhotoRepository'
import { photoFolderRepository } from '../db/repos/PhotoFolderRepository'
import { photoAnnotationRepository } from '../db/repos/PhotoAnnotationRepository'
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
  try {
    return await importEagleLibrary(
      lib,
      {
        findFolder: (parent, name) => photoFolderRepository.findByName(name, parent),
        createFolder: (parent, name) => photoFolderRepository.create(name, parent).id,
        addPhoto: (filePath, meta) => {
          const before = photoRepository.getPhotoByPath(filePath)
          const photo = photoRepository.addPhoto(filePath, meta)
          return { photo, isNew: !before }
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
