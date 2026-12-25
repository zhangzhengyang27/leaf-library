/**
 * Leaf · 托盘（D-013 阶段 3，对齐 Eagle「在系统选单上显示图示」）
 *
 * - 左键/右键：都打开菜单（2026-09-28 定稿：原「一点即截」误触率高，截图走菜单项）
 * - 菜单：番茄钟状态与快捷操作 / 迷你悬浮窗 / 专注护盾 / 显示主窗口 / 搜索 / 快速导入 / 截图 / 退出
 *
 * G-14：搜索与导入复用渲染层既有命令（app:openCommandPalette / app:menu-action），
 * 托盘只负责唤起窗口并转发，不重复实现业务。
 */
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron'
import { assetPath } from '../utils/assetPath'
import trayIcon from '../../../resources/tray.png?asset'
import { screenshotService } from '../services/ScreenshotService'
import { clipboardWatcherService } from '../services/ClipboardWatcherService'
import { findMainAppWindow } from '../frond/windows/LauncherWindowManager'
import {
  hideMiniTimerWindow,
  isMiniTimerVisible,
  setMiniTimerVisibilityListener,
  showMiniTimerWindow
} from '../frond/windows/MiniTimerWindowManager'
import { pomodoroRuntimeService } from '../frond/services/PomodoroRuntimeService'
import { focusShieldService } from '../frond/services/FocusShieldService'
import { describeTraySnapshot, type PomodoroRuntimeCommand } from '@shared/frond/pomodoroRuntime'

let tray: Tray | null = null
let unsubscribeRuntime: (() => void) | null = null
let lastMenuKey = ''

function dispatchPomodoroCommand(command: PomodoroRuntimeCommand): void {
  void import('../frond/ipc/pomodoro').then(({ sendPomodoroRuntimeCommand }) => {
    sendPomodoroRuntimeCommand(command)
  })
}

function buildTrayMenu(): Menu {
  const clipboardEnabled = clipboardWatcherService.isEnabled()
  const snapshot = pomodoroRuntimeService.getSnapshot()
  const status = describeTraySnapshot(snapshot)
  const shieldEnabled = focusShieldService.getConfig().enabled
  const toggleLabel =
    snapshot.status === 'running'
      ? '暂停专注'
      : snapshot.status === 'paused'
        ? '继续专注'
        : '开始专注'
  return Menu.buildFromTemplate([
    { label: status.primary, enabled: false },
    { label: status.secondary, enabled: false },
    { type: 'separator' },
    {
      label: toggleLabel,
      click: () => dispatchPomodoroCommand('toggle')
    },
    {
      label: '跳过当前阶段',
      click: () => dispatchPomodoroCommand('skip')
    },
    {
      label: '重置番茄钟',
      click: () => dispatchPomodoroCommand('reset')
    },
    {
      label: '打开番茄钟',
      click: () => openPomodoro()
    },
    {
      label: '显示迷你悬浮窗',
      type: 'checkbox',
      checked: isMiniTimerVisible(),
      click: (item) => {
        if (item.checked) showMiniTimerWindow()
        else hideMiniTimerWindow()
        refreshTrayMenu()
      }
    },
    {
      label: '开启专注护盾',
      type: 'checkbox',
      checked: shieldEnabled,
      click: (item) => {
        focusShieldService.setConfig({ enabled: item.checked })
        refreshTrayMenu()
      }
    },
    { type: 'separator' },
    {
      label: '显示主窗口',
      click: () => showMainWindow()
    },
    {
      label: '搜索素材…',
      click: () => sendAfterShow('app:openCommandPalette')
    },
    {
      label: '快速导入文件…',
      click: () => sendAfterShow('app:menu-action', { action: 'import-files' })
    },
    {
      label: '最近',
      submenu: [
        {
          label: '最近添加',
          click: () => sendAfterShow('app:menu-action', { action: 'recent-added' })
        },
        {
          label: '最近查看',
          click: () => sendAfterShow('app:menu-action', { action: 'recent-viewed' })
        }
      ]
    },
    {
      label: '截图',
      click: () => {
        void screenshotService.startCapture('region')
      }
    },
    { type: 'separator' },
    {
      label: '暂停剪贴板监听',
      type: 'checkbox',
      checked: clipboardWatcherService.isPaused(),
      enabled: clipboardEnabled,
      click: (item) => {
        clipboardWatcherService.setPaused(item.checked)
        refreshTrayMenu()
      }
    },
    { type: 'separator' },
    {
      label: '退出 Leaf',
      // app.quit()（而非 app.exit(0)）：走 will-quit 清理（关库/停监控/停剪藏服务）
      click: () => {
        app.quit()
      }
    }
  ])
}

function mainWindow(): BrowserWindow | null {
  const found = findMainAppWindow()
  if (found) return found
  return (
    BrowserWindow.getAllWindows().find((w) => !w.getParentWindow()) ??
    BrowserWindow.getAllWindows()[0] ??
    null
  )
}

function showMainWindow(): BrowserWindow | null {
  const target = mainWindow()
  if (target) {
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
  }
  return target
}

function openPomodoro(): void {
  const target = showMainWindow()
  if (!target || target.isDestroyed()) return
  target.webContents.send('frond:navigate', '/pomodoro')
}

/** G-14：托盘动作要等窗口显示后再发，避免隐藏/最小化时事件被渲染层丢掉 */
function sendAfterShow(channel: string, payload?: unknown): void {
  const win = showMainWindow()
  if (!win || win.isDestroyed()) return
  win.webContents.send(channel, payload)
}

export function refreshTrayMenu(): void {
  if (!tray) return
  const snapshot = pomodoroRuntimeService.getSnapshot()
  lastMenuKey = describeTraySnapshot(snapshot).menuKey
  tray.setContextMenu(buildTrayMenu())
}

function applyRuntimeStatus(forceMenu: boolean): void {
  if (!tray) return
  const description = describeTraySnapshot(pomodoroRuntimeService.getSnapshot())
  tray.setToolTip(description.tooltip)
  if (forceMenu || description.menuKey !== lastMenuKey) {
    lastMenuKey = description.menuKey
    tray.setContextMenu(buildTrayMenu())
  }
}

export function createTray(): void {
  if (tray) return
  // 18pt 彩色叶（tray.png + 同名 @2x 自动配对，系统按 18pt 画）；macOS 26 下 template
  // 形态状态项不被系统注册（electron#48812），故全平台统一彩色非 template 形态
  const imgPath = assetPath(trayIcon, __dirname)
  const image = nativeImage.createFromPath(imgPath)
  tray = new Tray(image)
  if (image.isEmpty()) {
    // 空图会得到一个 16px 宽、0 高的隐形状态项（2026-09-28 排查坑），必须显形
    console.warn(`[tray] 图标加载为空图: ${imgPath}`)
  }
  tray.setToolTip(describeTraySnapshot(pomodoroRuntimeService.getSnapshot()).tooltip)
  lastMenuKey = describeTraySnapshot(pomodoroRuntimeService.getSnapshot()).menuKey
  tray.setContextMenu(buildTrayMenu())
  unsubscribeRuntime = pomodoroRuntimeService.onChange(() => applyRuntimeStatus(false))
  // 迷你窗首次创建时 ready-to-show 异步显示，显示/隐藏后同步刷新托盘复选框状态
  setMiniTimerVisibilityListener(() => refreshTrayMenu())
}

export function removeTray(): void {
  setMiniTimerVisibilityListener(null)
  unsubscribeRuntime?.()
  unsubscribeRuntime = null
  if (tray) {
    tray.destroy()
    tray = null
  }
}
