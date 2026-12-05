/** F-14 · 演示者视图 IPC（白名单命令 + 状态广播） */
import { ipcMain } from 'electron'
import {
  closePresenter,
  forwardPresenterCommand,
  getPresenterState,
  openPresenter,
  updatePresenter
} from '../services/PresenterService'

export function registerPresenterIpcHandlers(): void {
  ipcMain.handle('presenter:open', (event, payload: unknown) =>
    openPresenter(payload, event.sender)
  )
  ipcMain.handle('presenter:update', (_event, payload: unknown) => updatePresenter(payload))
  ipcMain.handle('presenter:getState', () => getPresenterState())
  ipcMain.handle('presenter:close', () => closePresenter())
  ipcMain.on('presenter:command', (_event, cmd: unknown) => {
    forwardPresenterCommand(cmd)
  })
}
