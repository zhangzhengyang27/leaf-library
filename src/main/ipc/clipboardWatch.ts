/**
 * F8：剪贴板常驻监听 IPC（开关读写）。
 *
 * 注册时按偏好自启动/停轮询；will-quit 清理在 ClipboardWatcherService 内自包含。
 */

import { clipboardWatcherService } from '../services/ClipboardWatcherService'
import {
  CLIPBOARD_HISTORY_ENABLED_KEY,
  clipboardHistoryService
} from '../frond/services/ClipboardHistoryService'
import { frondPreferencesService } from '../frond/services/FrondPreferencesService'

import { safeHandle } from '../ipc/utils'
export function registerClipboardWatchIpcHandlers(): void {
  // 复用同一个 1s 轮询器：既服务 Leaf 素材自动导入，也服务 Frond 剪贴板文本历史
  clipboardWatcherService.setHistorySink({
    enabled: () => frondPreferencesService.get(CLIPBOARD_HISTORY_ENABLED_KEY) !== '0',
    record: (text) => {
      clipboardHistoryService.addText(text)
    }
  })
  clipboardWatcherService.init()

  safeHandle('clipboardWatch:getEnabled', (): boolean => clipboardWatcherService.isEnabled())

  safeHandle('clipboardWatch:setEnabled', (_e, on: boolean): boolean => {
    clipboardWatcherService.setEnabled(Boolean(on))
    return clipboardWatcherService.isEnabled()
  })

  // C-09：全局暂停/继续（监听仍开启，但不导入暂停期间的新内容）
  safeHandle('clipboardWatch:getState', () => clipboardWatcherService.getState())
  safeHandle('clipboardWatch:setPaused', (_e, paused: boolean) => {
    clipboardWatcherService.setPaused(Boolean(paused))
    return clipboardWatcherService.getState()
  })

  // C-09：按前台应用排除
  safeHandle('clipboardWatch:getExcludedApps', () => clipboardWatcherService.getExcludedApps())
  safeHandle('clipboardWatch:setExcludedApps', (_e, raw: string) =>
    clipboardWatcherService.setExcludedApps(String(raw ?? ''))
  )
}
