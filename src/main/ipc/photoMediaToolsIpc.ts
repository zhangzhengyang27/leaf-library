/**
 * photos:* IPC · 图片/音视频工具箱（压缩、尺寸、隐私清理、音视频转码、抽帧、GIF）
 *
 * 只接收已入库素材 id；产物统一落到当前库 converted/ 并作为新素材入库，原文件不动。
 * 错误逐条隔离：单条失败不影响批次其它素材，失败原因经 sanitizeIpcMessage 脱敏后返回。
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { activeSubdir } from '../modules/libraryRegistry'
import { photoRepository } from '../db/repos'
import type { Photo } from '../db/repos/PhotoRepository'
import type { AssetKind } from '@shared/assetTypes'
import { sanitizeFileNameBase } from '@shared/filename'
import { uniqueFilePath } from '../utils/screenshotFile'
import { sanitizeIpcMessage } from './utils'
import type { PhotoHandlerMap } from './photoIpcCommon'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import {
  cleanImageMetadata,
  compressImage,
  compressVideo,
  convertVideoToGif,
  extractAudioFromVideo,
  extractVideoFrame,
  resizeImage,
  stripMediaMetadata,
  transcodeAudio
} from '../services/MediaToolService'
import {
  isCleanableImageFile,
  isCompressibleImageFile,
  type AudioTranscodeOptions,
  type FrameExtractOptions,
  type ImageCompressOptions,
  type ImageResizeOptions,
  type MediaToolBatchResult,
  type MediaToolFailedItem,
  type MediaToolProcessedItem,
  type VideoCompressOptions,
  type VideoGifOptions
} from '@shared/mediaTools'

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

interface BatchConfig {
  eligible: (photo: Photo) => boolean
  output: (photo: Photo) => OutputSpec
  process: (photo: Photo, outPath: string) => Promise<ProcessResult>
}

function extOf(fileName: string): string {
  const ext = extname(fileName).toLowerCase()
  return ext ? ext.slice(1) : ''
}

function baseOf(fileName: string): string {
  const ext = extname(fileName)
  return sanitizeFileNameBase(basename(fileName, ext)) || 'file'
}

export function createPhotoMediaToolsIpc(deps: {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
}): PhotoHandlerMap {
  const { photoStore, getAssetProcessing } = deps

  async function executeBatch(ids: string[], cfg: BatchConfig): Promise<MediaToolBatchResult> {
    const dir = activeSubdir('converted')
    mkdirSync(dir, { recursive: true })
    const processed: MediaToolProcessedItem[] = []
    const failed: MediaToolFailedItem[] = []
    let skipped = 0

    for (const id of [...new Set(ids)]) {
      const photo = photoStore.getPhotoById(id)
      if (!photo) {
        failed.push({ sourceId: id, fileName: '', reason: '素材不存在' })
        continue
      }
      if (!existsSync(photo.filePath)) {
        failed.push({ sourceId: id, fileName: photo.fileName, reason: '文件不存在或已被移动' })
        continue
      }
      if (!cfg.eligible(photo)) {
        skipped += 1
        continue
      }
      const spec = cfg.output(photo)
      const outPath = uniqueFilePath(
        dir,
        `${baseOf(photo.fileName)}-${spec.suffix}`,
        `.${spec.ext}`
      )
      try {
        const beforeBytes = photo.fileSize > 0 ? photo.fileSize : 0
        const result = await cfg.process(photo, outPath)
        const created = photoRepository.addPhoto(outPath, {
          source: 'converted',
          kind: spec.kind,
          width: result.width,
          height: result.height,
          fileSize: result.bytes
        })
        getAssetProcessing()?.enqueue(created.id)
        processed.push({
          sourceId: photo.id,
          fileName: photo.fileName,
          outputId: created.id,
          outputName: created.fileName,
          beforeBytes,
          afterBytes: result.bytes ?? 0
        })
      } catch (error) {
        rmSync(outPath, { force: true })
        failed.push({
          sourceId: photo.id,
          fileName: photo.fileName,
          reason: sanitizeIpcMessage(error)
        })
      }
    }

    return { ok: failed.length === 0, processed, failed, skipped }
  }

  return {
    compressImages: (ids: string[], opts: ImageCompressOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'image' && isCompressibleImageFile(p.fileName),
        output: (p) => {
          const ext =
            opts.format === 'keep' ? extOf(p.fileName) : opts.format === 'jpg' ? 'jpg' : opts.format
          return { suffix: 'compressed', ext, kind: 'image' }
        },
        process: (p, outPath) => compressImage(p.filePath, outPath, opts)
      }),

    resizeImages: (ids: string[], opts: ImageResizeOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'image' && isCompressibleImageFile(p.fileName),
        output: (p) => ({ suffix: 'resized', ext: extOf(p.fileName), kind: 'image' }),
        process: (p, outPath) => resizeImage(p.filePath, outPath, opts)
      }),

    cleanPrivateMetadata: (ids: string[]) =>
      executeBatch(ids, {
        eligible: (p) =>
          (p.kind === 'image' && isCleanableImageFile(p.fileName)) ||
          p.kind === 'video' ||
          p.kind === 'audio',
        output: (p) => ({
          suffix: 'clean',
          ext: extOf(p.fileName),
          kind: p.kind
        }),
        process: async (p, outPath) => {
          if (p.kind === 'image') return cleanImageMetadata(p.filePath, outPath)
          return stripMediaMetadata(p.filePath, outPath)
        }
      }),

    compressVideos: (ids: string[], opts: VideoCompressOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'video',
        output: () => ({
          suffix: 'compressed',
          ext: opts.codec === 'vp9' ? 'webm' : 'mp4',
          kind: 'video'
        }),
        process: (p, outPath) => compressVideo(p.filePath, outPath, opts)
      }),

    transcodeAudio: (ids: string[], opts: AudioTranscodeOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'audio',
        output: () => ({ suffix: 'converted', ext: opts.format, kind: 'audio' }),
        process: (p, outPath) => transcodeAudio(p.filePath, outPath, opts)
      }),

    extractAudioFromVideos: (ids: string[], opts: AudioTranscodeOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'audio', ext: opts.format, kind: 'audio' }),
        process: (p, outPath) => extractAudioFromVideo(p.filePath, outPath, opts)
      }),

    extractVideoFrames: (ids: string[], opts: FrameExtractOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'frame', ext: opts.format, kind: 'image' }),
        process: (p, outPath) => extractVideoFrame(p.filePath, outPath, opts)
      }),

    convertVideosToGif: (ids: string[], opts: VideoGifOptions) =>
      executeBatch(ids, {
        eligible: (p) => p.kind === 'video',
        output: () => ({ suffix: 'gif', ext: 'gif', kind: 'image' }),
        process: (p, outPath) => convertVideoToGif(p.filePath, outPath, opts)
      })
  }
}
