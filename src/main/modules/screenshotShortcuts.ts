/**
 * 截图全局快捷键（对齐 docs/modules/08-screenshot.md US-SC-01 的 ⌘⇧A）。
 * 注意：不做成应用菜单 accelerator——globalShortcut 与菜单 accelerator 双注册会双触发。
 */
import { globalShortcut } from 'electron'
import { screenshotService } from '../services/ScreenshotService'
import { NotificationService } from '../services/NotificationService'

export const SCREENSHOT_ACCELERATOR = 'CommandOrControl+Shift+A'

let registered = false
/** 已就「注册失败」通知过用户（设置页手动重试开关时也避免重复弹通知） */
let failNotified = false
/** 注册失败日志只打一次，避免设置保存/重复 reapply 刷日志 */
let failureLogged = false

export interface ReapplyScreenshotShortcutOptions {
  /**
   * 是否在注册失败时弹出系统通知。
   * 启动流程传 false：组合键被其它应用常驻占用时每次启动都弹系统通知会骚扰用户，
   * 仅记录日志；用户在设置里主动切换截图快捷键开关时才传 true 给出一次反馈。
   */
  notifyOnFailure?: boolean
}

/** 按设置开关挂/摘快捷键（启动与设置变更时调用） */
export function reapplyScreenshotShortcut(options: ReapplyScreenshotShortcutOptions = {}): void {
  const enabled = screenshotService.getSettings().shortcutEnabled
  if (enabled && !registered) {
    const ok = globalShortcut.register(SCREENSHOT_ACCELERATOR, () => {
      void screenshotService.startCapture('region')
    })
    registered = ok
    if (ok) {
      failNotified = false
      failureLogged = false
    } else {
      if (!failureLogged) {
        failureLogged = true
        // 注册失败通常是其他应用（如 iShot）已占用该组合键——日志留痕便于排查
        console.warn(
          `[Screenshot] globalShortcut ${SCREENSHOT_ACCELERATOR} register failed (occupied?)`
        )
      }
      if (options.notifyOnFailure && !failNotified) {
        failNotified = true
        NotificationService.getInstance().showInfo(
          '截图快捷键注册失败',
          `${SCREENSHOT_ACCELERATOR} 可能已被其它应用（如 iShot）占用，请在设置中更换或关闭占用方`
        )
      }
    }
  } else if (!enabled) {
    if (registered) globalShortcut.unregister(SCREENSHOT_ACCELERATOR)
    registered = false
    failNotified = false
    failureLogged = false
  }
}

export function unregisterScreenshotShortcut(): void {
  if (registered) {
    globalShortcut.unregister(SCREENSHOT_ACCELERATOR)
    registered = false
  }
  failNotified = false
  failureLogged = false
}
