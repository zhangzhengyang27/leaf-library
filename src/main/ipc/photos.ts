import type { BrowserWindow } from 'electron'
import { photoFolderRepository } from '../db/repos'
import type { PhotoDataStore } from '../stores/PhotoDataStore'
import type { AssetProcessingService } from '../services/AssetProcessingService'
import { registerPhotoFileIpc } from './photoFileIpc'
import { createPhotoExportIpc } from './photoExportIpc'
import {
  createImportDepsFactory,
  newImportCounters,
  buildImportReport,
  registerPhotoHandlers,
  type ImportCounters
} from './photoIpcCommon'
import { createPhotoIpcCore } from './photoIpcCore'
import { createPhotoIpcManage } from './photoIpcManage'
import { createPhotoIpcTools } from './photoIpcTools'
import { createPhotoMediaToolsIpc } from './photoMediaToolsIpc'

export type { ImportCounters }

/**
 * photos:* IPC 注册入口：按职责拆为三组（photoIpcCore / photoIpcManage / photoIpcTools），
 * 文件系统与导出类通道见 photoFileIpc / photoExportIpc。
 */
export function registerPhotoIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  photoStore: PhotoDataStore,
  getAssetProcessing: () => AssetProcessingService | null
): void {
  /** 挂载点：只认库里真实存在的文件夹 id，其余（null/坏 id）一律归到侧栏根级 */
  const resolveParentFolder = (raw: unknown): string | null =>
    typeof raw === 'string' && raw && photoFolderRepository.getById(raw) ? raw : null

  const importDeps = createImportDepsFactory({ photoStore, getAssetProcessing })

  registerPhotoHandlers({
    ...createPhotoIpcCore({
      getMainWindow,
      photoStore,
      getAssetProcessing,
      resolveParentFolder,
      importDeps
    }),
    ...createPhotoIpcManage({ photoStore, getAssetProcessing }),
    ...createPhotoIpcTools({ photoStore, getAssetProcessing, getMainWindow }),
    ...createPhotoMediaToolsIpc({ photoStore, getAssetProcessing, getMainWindow }),
    ...createPhotoExportIpc({ getMainWindow, photoStore })
  })

  registerPhotoFileIpc({
    getMainWindow,
    photoStore,
    resolveParentFolder,
    importDeps,
    newImportCounters,
    buildImportReport
  })
}
