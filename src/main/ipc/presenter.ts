/** F-14 · 演示者视图 IPC（白名单命令 + 状态广播） */
import { ipcMain } from 'electron'
import {
  closePresenter,
  forwardPresenterCommand,
  getPresenterState,
  openPresenter,
  updatePresenter
} from '../services/PresenterService'

import { safeHandle } from '../ipc/utils'
export function registerPresenterIpcHandlers(): void {
  safeHandle('presenter:open', (event, payload: unknown) => openPresenter(payload, event.sender))
  safeHandle('presenter:update', (_event, payload: unknown) => updatePresenter(payload))
  safeHandle('presenter:getState', () => getPresenterState())
  safeHandle('presenter:close', () => closePresenter())
  ipcMain.on('presenter:command', (_event, cmd: unknown) => {
    forwardPresenterCommand(cmd)
  })
}
