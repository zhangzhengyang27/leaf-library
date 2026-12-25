import {
  AutoUpdateService,
  getUpdateChannel,
  setUpdateChannel,
  type UpdateStatus
} from '../services/AutoUpdateService'

import { safeHandle } from '../ipc/utils'
export function registerAutoUpdateIpcHandlers(): void {
  safeHandle('update:check', async (): Promise<UpdateStatus> => {
    return AutoUpdateService.checkForUpdates()
  })

  safeHandle('update:download', async (): Promise<void> => {
    await AutoUpdateService.downloadUpdate()
  })

  safeHandle('update:install', (): void => {
    AutoUpdateService.quitAndInstall()
  })

  safeHandle('update:getStatus', (): UpdateStatus => {
    return AutoUpdateService.getStatus()
  })

  safeHandle('update:getCurrentVersion', (): string => {
    return AutoUpdateService.getCurrentVersion()
  })

  safeHandle('update:getChannel', (): string => getUpdateChannel())

  safeHandle('update:setChannel', (_e, channel: unknown) => setUpdateChannel(channel))
}
