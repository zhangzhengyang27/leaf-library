/**
 * photos:* IPC · 图片/音视频工具箱（后台队列 + 进度事件 + 取消 + ExifTool 配置）
 *
 * - mediaToolStart 只接收一条已校验的 MediaToolRequest（库内 UUID + 结构化参数）；
 * - 任务由 MediaToolJobQueue 串行后台执行，进度通过 photos:mediaToolProgress 推给渲染层；
 * - 产物由 MediaToolBatchRunner 统一落到当前库 converted/ 并作为新素材入库，原文件不动；
 * - mediaToolCancel 可取消排队中或运行中的任务；mediaToolList 用于面板重新挂载后恢复状态；
 * - ExifTool 可选外部工具：支持只读探测、设置路径（持久化到偏好）、浏览选择可执行文件。
 */
import type { BrowserWindow } from 'electron'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import type { PhotoHandlerMap } from './photoIpcCommon'
import { sanitizeIpcMessage } from './utils'
import { showOpenDialogFor } from '../modules/dialogs'
import { preferencesStore } from '../stores'
import { executeMediaToolRequest } from '../services/MediaToolBatchRunner'
import { MediaToolJobQueue } from '../services/MediaToolJobQueue'
import { detectExifToolInfo, setPreferredExifToolPath } from '../services/MediaToolService'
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
  async function getCapabilities(force = false): Promise<MediaToolsCapabilities> {
    const configuredExiftoolPath = preferencesStore.getExiftoolPath()
    setPreferredExifToolPath(configuredExiftoolPath)
    const info = await detectExifToolInfo(force)
    return {
      exiftoolAvailable: info.path !== null,
      exiftoolPath: info.path,
      exiftoolSource: info.source,
      configuredExiftoolPath
    }
  }

  setPreferredExifToolPath(preferencesStore.getExiftoolPath())

  const queue = new MediaToolJobQueue({
    execute: (request, ctx) => {
      setPreferredExifToolPath(preferencesStore.getExiftoolPath())
      return executeMediaToolRequest(
        request,
        { photoStore: deps.photoStore, getAssetProcessing: deps.getAssetProcessing },
        ctx
      )
    },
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
    mediaToolCapabilities: (): Promise<MediaToolsCapabilities> => getCapabilities(false),
    mediaToolProbeExiftool: (): Promise<MediaToolsCapabilities> => getCapabilities(true),
    mediaToolSetExiftoolPath: async (rawPath: string): Promise<MediaToolsCapabilities> => {
      const path = preferencesStore.setExiftoolPath(rawPath.trim())
      setPreferredExifToolPath(path)
      return getCapabilities(true)
    },
    mediaToolPickExiftool: async (): Promise<string> => {
      const options =
        process.platform === 'win32'
          ? {
              title: '选择 ExifTool 可执行文件',
              properties: ['openFile' as const],
              filters: [
                { name: '可执行文件', extensions: ['exe'] },
                { name: '所有文件', extensions: ['*'] }
              ]
            }
          : { title: '选择 ExifTool 可执行文件', properties: ['openFile' as const] }
      const result = await showOpenDialogFor(deps.getMainWindow(), options)
      return result.canceled ? '' : (result.filePaths[0] ?? '')
    }
  }
}
