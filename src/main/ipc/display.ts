/**
 * 色彩管理 IPC：读取/切换色彩配置、重启应用使配置生效。
 */
import { app, BrowserWindow } from 'electron'
import type { DisplayColorProfileState } from '@shared/colorManagement'
import { getDisplayColorProfileState, setDisplayColorProfile } from '../modules/displayConfig'
import { installAppMenu } from '../modules/appMenu'
import { registerHandlers } from './utils'

function broadcastColorProfileState(state: DisplayColorProfileState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('display:colorProfileChanged', state)
  }
}

export function registerDisplayIpcHandlers(): void {
  registerHandlers({
    'display:getColorProfile': () => getDisplayColorProfileState(),
    'display:setColorProfile': (_event, profile: unknown) => {
      const result = setDisplayColorProfile(profile)
      if (result.ok) {
        installAppMenu()
        broadcastColorProfileState(result)
      }
      return result
    },
    'display:restart': () => {
      app.relaunch()
      app.quit()
    }
  })
}
