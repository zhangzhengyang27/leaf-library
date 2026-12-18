/**
 * MediaToolBatchRunner · 媒体工具批处理执行器
 *
 * 负责把一条 MediaToolRequest 落到具体素材：校验可处理范围、生成 unique 输出路径、
 * 调用 MediaToolService 处理、写入 converted/ 并入库、送入缩略图/元数据处理队列。
 * 逐条隔离失败；支持 AbortSignal 取消与逐条进度回调，由 MediaToolJobQueue 驱动。
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { activeSubdir } from '../modules/libraryRegistry'
import { photoRepository } from '../db/repos'
import type { Photo } from '../db/repos/PhotoRepository'
import type { AssetKind } from '@shared/assetTypes'
import { sanitizeFileNameBase } from '@shared/filename'
import { uniqueFilePath } from '../utils/screenshotFile'
import { sanitizeIpcMessage } from '../ipc/utils'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from './AssetProcessingService'
import {
  cleanImageMetadata,
  compressImage,
  compressVideo,
  convertVideoToGif,
  extractAudioFromVideo,
  extractVideoFrame,
  isMediaToolCancelled,
  resizeImage,
  stripMediaMetadata,
  transcodeAudio
} from './MediaToolService'
import {
  isCleanableImageFile,
  isCompressibleImageFile,
  type MediaToolBatchResult,
  type MediaToolFailedItem,
  type MediaToolProcessedItem,
  type MediaToolRequest
} from '@shared/mediaTools'

export interface MediaToolBatchDeps {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
}

export interface MediaToolBatchProgress {
  processed: number
  failed: number
  skipped: number
  completed: number
  currentFile?: string
}

export interface MediaToolBatchContext {
  signal?: AbortSignal
  onProgress?: (progress: MediaToolBatchProgress) => void
}

interface OutputSpec {
  suffix: string
  ext: string
  kind: AssetKind
}

interface ProcessResult {
  width?: number
  height?: number
  bytes?: number
}

interface BatchSpec {
  eligible: (photo: Photo) => boolean
  output: (photo: Photo) => OutputSpec
  process: (photo: Photo, outPath: string, signal?: AbortSignal) => Promise<ProcessResult>
}

function extOf(fileName: string): string {
  const ext = extname(fileName).toLowerCase()
  return ext ? ext.slice(1) : ''
}

function baseOf(fileName: string): string {
  const ext = extname(fileName)
  return sanitizeFileNameBase(basename(fileName, ext)) || 'file'
}

function cleanupPartialOutput(path: string): void {
  try {
    // Windows 上 FFmpeg 进程刚被终止时文件句柄释放有延迟，重试删除避免残留半成品
    rmSync(path, { force: true, maxRetries: 10, retryDelay: 50 })
  } catch {
    /* 半成品清理失败不覆盖取消/失败结果 */
  }
}

function specFor(request: MediaToolRequest): BatchSpec {
  switch (request.tool) {
    case 'image-compress': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'image' && isCompressibleImageFile(p.fileName),
        output: (p) => {
          const ext =
            opts.format === 'keep' ? extOf(p.fileName) : opts.format === 'jpg' ? 'jpg' : opts.format
          return { suffix: 'compressed', ext, kind: 'image' }
        },
        process: (p, outPath, signal) => compressImage(p.filePath, outPath, opts, signal)
      }
    }
    case 'image-resize': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'image' && isCompressibleImageFile(p.fileName),
        output: (p) => ({ suffix: 'resized', ext: extOf(p.fileName), kind: 'image' }),
        process: (p, outPath, signal) => resizeImage(p.filePath, outPath, opts, signal)
      }
    }
    case 'privacy-clean':
      return {
        eligible: (p) =>
          (p.kind === 'image' && isCleanableImageFile(p.fileName)) ||
          p.kind === 'video' ||
          p.kind === 'audio',
        output: (p) => ({ suffix: 'clean', ext: extOf(p.fileName), kind: p.kind }),
        process: async (p, outPath, signal) => {
          if (p.kind === 'image') return cleanImageMetadata(p.filePath, outPath, signal)
          return stripMediaMetadata(p.filePath, outPath, signal)
        }
      }
    case 'video-compress': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'video',
        output: () => ({
          suffix: 'compressed',
          ext: opts.codec === 'vp9' ? 'webm' : 'mp4',
          kind: 'video'
        }),
        process: (p, outPath, signal) => compressVideo(p.filePath, outPath, opts, signal)
      }
    }
    case 'audio-convert': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'audio',
        output: () => ({ suffix: 'converted', ext: opts.format, kind: 'audio' }),
        process: (p, outPath, signal) => transcodeAudio(p.filePath, outPath, opts, signal)
      }
    }
    case 'extract-audio': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'audio', ext: opts.format, kind: 'audio' }),
        process: (p, outPath, signal) => extractAudioFromVideo(p.filePath, outPath, opts, signal)
      }
    }
    case 'extract-frame': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'frame', ext: opts.format, kind: 'image' }),
        process: (p, outPath, signal) => extractVideoFrame(p.filePath, outPath, opts, signal)
      }
    }
    case 'video-to-gif': {
      const opts = request.options
      return {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'gif', ext: 'gif', kind: 'image' }),
        process: (p, outPath, signal) => convertVideoToGif(p.filePath, outPath, opts, signal)
      }
    }
  }
}

export async function executeMediaToolRequest(
  request: MediaToolRequest,
  deps: { photoStore: PhotoDataStore; getAssetProcessing: () => AssetProcessingService | null },
  ctx: MediaToolBatchContext = {}
): Promise<MediaToolBatchResult> {
  const uniqueIds = [...new Set(request.ids)]
  const spec = specFor(request)
  const dir = activeSubdir('converted')
  mkdirSync(dir, { recursive: true })

  const processedItems: MediaToolProcessedItem[] = []
  const failedItems: MediaToolFailedItem[] = []
  let skipped = 0
  let failed = 0
  let completed = 0
  let currentFile: string | undefined
  let cancelled = false

  const emit = (): void => {
    ctx.onProgress?.({
      processed: processedItems.length,
      failed,
      skipped,
      completed,
      currentFile
    })
  }

  emit()

  for (const id of uniqueIds) {
    if (ctx.signal?.aborted) {
      cancelled = true
      break
    }
    const photo = deps.photoStore.getPhotoById(id)
    if (!photo) {
      failedItems.push({ sourceId: id, fileName: '', reason: '素材不存在' })
      failed += 1
      completed += 1
      emit()
      continue
    }
    if (!existsSync(photo.filePath)) {
      failedItems.push({
        sourceId: photo.id,
        fileName: photo.fileName,
        reason: '文件不存在或已被移动'
      })
      failed += 1
      completed += 1
      emit()
      continue
    }
    if (!spec.eligible(photo)) {
      skipped += 1
      completed += 1
      emit()
      continue
    }

    const outputSpec = spec.output(photo)
    const outPath = uniqueFilePath(
      dir,
      `${baseOf(photo.fileName)}-${outputSpec.suffix}`,
      `.${outputSpec.ext}`
    )
    currentFile = photo.fileName
    emit()
    try {
      const beforeBytes = photo.fileSize > 0 ? photo.fileSize : 0
      const result = await spec.process(photo, outPath, ctx.signal)
      if (ctx.signal?.aborted) {
        cleanupPartialOutput(outPath)
        currentFile = undefined
        cancelled = true
        break
      }
      const created = photoRepository.addPhoto(outPath, {
        source: 'converted',
        kind: outputSpec.kind,
        width: result.width,
        height: result.height,
        fileSize: result.bytes
      })
      deps.getAssetProcessing()?.enqueue(created.id)
      processedItems.push({
        sourceId: photo.id,
        fileName: photo.fileName,
        outputId: created.id,
        outputName: created.fileName,
        outputPath: outPath,
        beforeBytes,
        afterBytes: result.bytes ?? 0
      })
      completed += 1
    } catch (error) {
      cleanupPartialOutput(outPath)
      if (ctx.signal?.aborted || isMediaToolCancelled(error)) {
        currentFile = undefined
        cancelled = true
        break
      }
      failedItems.push({
        sourceId: photo.id,
        fileName: photo.fileName,
        reason: sanitizeIpcMessage(error)
      })
      failed += 1
      completed += 1
    }
    currentFile = undefined
    emit()
  }

  return {
    ok: failedItems.length === 0 && !cancelled,
    processed: processedItems,
    failed: failedItems,
    skipped,
    ...(cancelled ? { cancelled: true } : {})
  }
}
