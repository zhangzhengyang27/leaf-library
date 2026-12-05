/**
 * F8：剪贴板常驻监听 IPC（开关读写）。
 *
 * 注册时按偏好自启动/停轮询；will-quit 清理在 ClipboardWatcherService 内自包含。
 */
import { ipcMain } from 'electron'
import { clipboardWatcherService } from '../services/ClipboardWatcherService'

export function registerClipboardWatchIpcHandlers(): void {
  clipboardWatcherService.init()

  ipcMain.handle('clipboardWatch:getEnabled', (): boolean => clipboardWatcherService.isEnabled())

  ipcMain.handle('clipboardWatch:setEnabled', (_e, on: boolean): boolean => {
    clipboardWatcherService.setEnabled(Boolean(on))
    return clipboardWatcherService.isEnabled()
  })

  // C-09：全局暂停/继续（监听仍开启，但不导入暂停期间的新内容）
  ipcMain.handle('clipboardWatch:getState', () => clipboardWatcherService.getState())
  ipcMain.handle('clipboardWatch:setPaused', (_e, paused: boolean) => {
    clipboardWatcherService.setPaused(Boolean(paused))
    return clipboardWatcherService.getState()
  })

  // C-09：按前台应用排除
  ipcMain.handle('clipboardWatch:getExcludedApps', () => clipboardWatcherService.getExcludedApps())
  ipcMain.handle('clipboardWatch:setExcludedApps', (_e, raw: string) =>
    clipboardWatcherService.setExcludedApps(String(raw ?? ''))
  )
}
