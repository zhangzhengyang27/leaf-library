/**
 * photos:* IPC 的公共部分：schema 注册助手、导入计数/失败清单与目录镜像建夹依赖工厂。
 */
import { PHOTO_IPC_SCHEMAS } from './photosSchemas'
import { registerPrefixedHandlers } from './utils'
import { photoFolderRepository } from '../db/repos'
import type { ImportDeps, ScanFailure } from '../services/ImportFolderTree'
import type { ImportFailure, ImportReport } from '@shared/importTypes'
import type {
  PhotoDataStore,
  ImportAddOptions,
  ImportDuplicatePolicy,
  ImportMeta
} from '../stores/PhotoDataStore'
import type { Photo } from '../db/repos/PhotoRepository'
import type { AssetProcessingService } from '../services/AssetProcessingService'

export type PhotoHandlerMap = Parameters<typeof registerPrefixedHandlers>[1]

/** I-07：photos 前缀的通道统一挂 schema，避免第三个实参把整段 handler 缩进重排 */
export const registerPhotoHandlers = (methods: PhotoHandlerMap): void =>
  registerPrefixedHandlers('photos', methods, PHOTO_IPC_SCHEMAS)
/** C-15：一次导入的计数与失败清单（主进程侧汇总后回给渲染层） */
export interface ImportCounters {
  failures: ImportFailure[]
  skipped: number
  replaced: number
  metadataOnly: number
}

export const newImportCounters = (): ImportCounters => ({
  failures: [],
  skipped: 0,
  replaced: 0,
  metadataOnly: 0
})

export const pushImportFailure = (counters: ImportCounters, path: string, reason: string): void => {
  if (counters.failures.some((f) => f.path === path && f.reason === reason)) return
  counters.failures.push({ path, reason })
}

export const importAddOptions = (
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

export const buildImportReport = (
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
export const safeAddPhotos = (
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
export type ImportDepsFactory = (
  policy?: ImportDuplicatePolicy,
  counters?: ImportCounters,
  shouldStop?: () => boolean
) => ImportDeps<Photo>

/** 目录镜像建夹所需的依赖（ImportFolderTree 服务不直接 import 仓库，方便单测注入） */
export function createImportDepsFactory(deps: {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
}): ImportDepsFactory {
  const { photoStore, getAssetProcessing } = deps
  return (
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
}
