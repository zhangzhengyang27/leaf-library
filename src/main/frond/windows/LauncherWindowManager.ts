/**
 * Leaf × Frond · 胶囊启动器窗口管理器
 *
 * - 独立 BrowserWindow（launcher.html），透明、无边框、置顶、不占任务栏
 * - 折叠态只有胶囊高度（约 68px），展开后按结果面板高度增长，避免透明区域拦截点击
 * - 全局快捷键复用 Leaf 的 shortcuts.json（id: launcher），改键后自动重绑
 * - 失焦隐藏按配置 FrondLauncherConfig.hideOnBlur 执行
 */
import { BrowserWindow, globalShortcut, screen, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { log } from '../../services/LogService'
import { shortcutAccelerator, onShortcutConfigChange } from '../../modules/shortcutConfig'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import { captureForegroundTarget } from '../services/system/ForegroundTracker'

const WIDTH = 760
const COLLAPSED_HEIGHT = 68
const EXPANDED_HEIGHT = 480

let launcherWindow: BrowserWindow | null = null
let expanded = false
let registeredAccel: string | null = null
let unsubscribeShortcut: (() => void) | null = null

function launcherEntryUrl(): string {
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/launcher.html`
  }
  return pathToFileURL(join(__dirname, '../renderer/launcher.html')).toString()
}

function entryFileUrl(): string {
  return pathToFileURL(join(__dirname, '../renderer/launcher.html')).toString()
}

function currentHeight(): number {
  return expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT
}

function positionWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const { x, y, width, height } = display.workArea
  const winW = WIDTH
  const winH = currentHeight()
  const targetX = Math.round(x + (width - winW) / 2)
  const targetY = Math.round(
    y + Math.min(Math.max(80, height * 0.16), Math.max(80, height - winH - 16))
  )
  win.setBounds({ x: targetX, y: targetY, width: winW, height: winH }, false)
}

function createLauncherWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: WIDTH,
    height: currentHeight(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    roundedCorners: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      spellcheck: false,
      webSecurity: true,
      backgroundThrottling: false
    }
  })

  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }

  win.webContents.setWindowOpenHandler((details) => {
    if (details.url.startsWith('https://')) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const allowed = entryFileUrl()
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const ok =
      (is.dev && devUrl !== undefined && url.startsWith(devUrl)) || url.split('#')[0] === allowed
    if (!ok) event.preventDefault()
  })

  win.on('blur', () => {
    const cfg = frondPreferencesService.getLauncherConfig()
    if (!cfg.hideOnBlur) return
    setTimeout(() => {
      if (!launcherWindow || launcherWindow.isDestroyed()) return
      if (!launcherWindow.isFocused() && launcherWindow.isVisible()) hideLauncher()
    }, 80)
  })

  win.on('closed', () => {
    launcherWindow = null
  })

  win.once('ready-to-show', () => {
    // 窗口由 showLauncher 控制显隐，这里不抢焦点
  })

  void win.loadURL(launcherEntryUrl()).catch((error) => {
    log.error('frond-launcher', 'load launcher.html failed', error)
  })

  return win
}

export function getLauncherWindow(): BrowserWindow | null {
  return launcherWindow && !launcherWindow.isDestroyed() ? launcherWindow : null
}

export function isLauncherVisible(): boolean {
  const win = getLauncherWindow()
  return !!win && win.isVisible()
}

export async function showLauncher(): Promise<void> {
  // 菜单栏搜索需要唤起前的前台窗口：先快照再抢焦点（Windows 辅助 exe ~20ms，macOS AppleScript ~100ms）
  if (!isLauncherVisible()) await captureForegroundTarget()
  let win = getLauncherWindow()
  if (!win) {
    launcherWindow = createLauncherWindow()
    win = launcherWindow
  }
  positionWindow(win)
  win.show()
  win.focus()
  if (!win.isDestroyed()) win.webContents.send('frond:launcher:visibility', true)
}

export function hideLauncher(): void {
  const win = getLauncherWindow()
  if (!win) return
  if (!win.isDestroyed()) {
    win.webContents.send('frond:launcher:visibility', false)
    win.hide()
  }
}

export async function toggleLauncher(): Promise<void> {
  if (isLauncherVisible()) hideLauncher()
  else await showLauncher()
}

/** 渲染层根据是否有搜索结果/面板内容调整窗口高度；坐标同时保持顶部居中 */
export function setLauncherExpanded(next: boolean): boolean {
  expanded = next
  const win = getLauncherWindow()
  if (!win) return expanded
  const bounds = win.getBounds()
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const { x, width } = display.workArea
  const height = currentHeight()
  win.setBounds(
    { x: Math.round(x + (width - WIDTH) / 2), y: bounds.y, width: WIDTH, height },
    false
  )
  return expanded
}

/**
 * 定位主应用窗口：排除启动器、护盾、浮动笔记与插件窗口，避免辅助窗口被误当作主窗。
 */
export function findMainAppWindow(): BrowserWindow | null {
  const launcher = getLauncherWindow()
  return (
    BrowserWindow.getAllWindows().find((w) => {
      if (w === launcher || w.isDestroyed() || w.getParentWindow()) return false
      const url = w.webContents.getURL()
      if (!url) return false
      if (
        url.includes('launcher.html') ||
        url.includes('shield.html') ||
        url.includes('note.html') ||
        url.includes('mini-timer.html')
      ) {
        return false
      }
      if (url.startsWith('plugin://')) return false
      return true
    }) ?? null
  )
}

export function focusMainWindow(): void {
  const main = findMainAppWindow()
  if (!main) return
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
}

function refreshLauncherShortcut(): void {
  if (registeredAccel) {
    try {
      globalShortcut.unregister(registeredAccel)
    } catch {
      /* ignore */
    }
    registeredAccel = null
  }
  const accel = shortcutAccelerator('launcher')
  if (!accel) return
  try {
    const ok = globalShortcut.register(accel, () => {
      void toggleLauncher()
    })
    if (ok) registeredAccel = accel
    // 注册失败仅记日志：此前截图快捷键失败反复弹系统通知引起用户反感
    else log.warn('frond-launcher', `launcher shortcut occupied: ${accel}`)
  } catch (error) {
    log.warn('frond-launcher', `launcher shortcut invalid: ${accel}`, error)
  }
}

export function initLauncherShortcut(): void {
  refreshLauncherShortcut()
  if (!unsubscribeShortcut) {
    unsubscribeShortcut = onShortcutConfigChange(() => refreshLauncherShortcut())
  }
}

export function disposeLauncher(): void {
  if (unsubscribeShortcut) {
    unsubscribeShortcut()
    unsubscribeShortcut = null
  }
  if (registeredAccel) {
    try {
      globalShortcut.unregister(registeredAccel)
    } catch {
      /* ignore */
    }
    registeredAccel = null
  }
  const win = getLauncherWindow()
  if (win && !win.isDestroyed()) win.destroy()
  launcherWindow = null
}
