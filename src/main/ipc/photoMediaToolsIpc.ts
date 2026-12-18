/**
 * photos:* IPC · 图片/音视频工具箱（后台队列 + 进度事件 + 取消）
 *
 * - mediaToolStart 只接收一条已校验的 MediaToolRequest（库内 UUID + 结构化参数）；
 * - 任务由 MediaToolJobQueue 串行后台执行，进度通过 photos:mediaToolProgress 推给渲染层；
 * - 产物由 MediaToolBatchRunner 统一落到当前库 converted/ 并作为新素材入库，原文件不动；
 * - mediaToolCancel 可取消排队中或运行中的任务；mediaToolList 用于面板重新挂载后恢复状态。
 */
import type { BrowserWindow } from 'electron'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import type { PhotoHandlerMap } from './photoIpcCommon'
import { sanitizeIpcMessage } from './utils'
import { executeMediaToolRequest } from '../services/MediaToolBatchRunner'
import { MediaToolJobQueue } from '../services/MediaToolJobQueue'
import { detectExifTool } from '../services/MediaToolService'
import type {
  MediaJobHandle,
  MediaJobProgress,
  MediaToolRequest,
  MediaToolsCapabilities
} from '@shared/mediaTools'

export const MEDIA_TOOL_PROGRESS_CHANNEL = 'photos:mediaToolProgress'

export function createPhotoMediaToolsIpc(deps: {
  photoStore: PhotoDataStore
  getAssetProcessing: () => AssetProcessingService | null
  getMainWindow: () => BrowserWindow | null
}): PhotoHandlerMap {
  const queue = new MediaToolJobQueue({
    execute: (request, ctx) =>
      executeMediaToolRequest(
        request,
        { photoStore: deps.photoStore, getAssetProcessing: deps.getAssetProcessing },
        ctx
      ),
    emit: (progress: MediaJobProgress) => {
      const win = deps.getMainWindow()
      if (win && !win.isDestroyed()) {
        win.webContents.send(MEDIA_TOOL_PROGRESS_CHANNEL, progress)
      }
    },
    formatError: sanitizeIpcMessage
  })

  return {
    mediaToolStart: (request: MediaToolRequest): MediaJobHandle => queue.start(request),
    mediaToolCancel: (jobId: string): boolean => queue.cancel(jobId),
    mediaToolList: (): MediaJobProgress[] => queue.list(),
    mediaToolCapabilities: async (): Promise<MediaToolsCapabilities> => ({
      exiftoolAvailable: (await detectExifTool()) !== null
    })
  }
}
