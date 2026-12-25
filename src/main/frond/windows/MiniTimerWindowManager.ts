/**
 * Leaf × Frond · 番茄钟迷你悬浮窗
 *
 * 无边框、透明、置顶、可拖动、跳过任务栏；默认定位主屏工作区右下角。
 * 窗口只做展示与转发控制命令，数据来自主进程 PomodoroRuntimeService。
 */
import { BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { log } from '../../services/LogService'
import type { PomodoroRuntimeSnapshot } from '@shared/frond/pomodoroRuntime'

const MINI_W = 256
const MINI_H = 150
const EDGE_GAP = 16

let miniWindow: BrowserWindow | null = null
let visibilityListener: ((visible: boolean) => void) | null = null
let desiredVisible = false
let revealFallbackTimer: ReturnType<typeof setTimeout> | null = null

function clearRevealFallback(): void {
  if (revealFallbackTimer) {
    clearTimeout(revealFallbackTimer)
    revealFallbackTimer = null
  }
}

function notifyVisibility(): void {
  visibilityListener?.(isMiniTimerVisible())
}

/** 首次显示兜底：部分 Wayland 合成器下隐藏窗口不会触发 ready-to-show */
function revealMiniTimerWindow(win: BrowserWindow): void {
  clearRevealFallback()
  if (!desiredVisible || win.isDestroyed() || miniWindow !== win) return
  if (!win.isVisible()) win.showInactive()
  notifyVisibility()
}

export function setMiniTimerVisibilityListener(
  listener: ((visible: boolean) => void) | null
): void {
  visibilityListener = listener
}

function entryUrl(): string {
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/mini-timer.html`
  }
  return pathToFileURL(join(__dirname, '../renderer/mini-timer.html')).toString()
}

export function getMiniTimerWindow(): BrowserWindow | null {
  return miniWindow && !miniWindow.isDestroyed() ? miniWindow : null
}

function createMiniTimerWindow(): BrowserWindow {
  const display = screen.getPrimaryDisplay()
  const { x, y, width, height } = display.workArea
  const win = new BrowserWindow({
    width: MINI_W,
    height: MINI_H,
    x: Math.max(x, x + width - MINI_W - EDGE_GAP),
    y: Math.max(y, y + height - MINI_H - EDGE_GAP),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })
  win.setAlwaysOnTop(true, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  const prodUrl = pathToFileURL(join(__dirname, '../renderer/mini-timer.html')).toString()
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const ok = (is.dev && devUrl !== undefined && url.startsWith(devUrl)) || url === prodUrl
    if (!ok) event.preventDefault()
  })
  win.once('ready-to-show', () => revealMiniTimerWindow(win))
  win.webContents.once('did-finish-load', () => {
    setTimeout(() => revealMiniTimerWindow(win), 50)
  })
  win.on('show', notifyVisibility)
  win.on('hide', notifyVisibility)
  win.on('closed', () => {
    clearRevealFallback()
    desiredVisible = false
    miniWindow = null
    notifyVisibility()
  })
  void win.loadURL(entryUrl()).catch((error) => {
    log.error('frond-mini', 'load mini-timer.html failed', error)
  })
  return win
}

export function showMiniTimerWindow(): boolean {
  desiredVisible = true
  const win = getMiniTimerWindow()
  if (!win) {
    const created = createMiniTimerWindow()
    miniWindow = created
    // ready-to-show 在 Wayland headless 等场景可能不触发：900ms 后仍未显示则强制显示
    clearRevealFallback()
    revealFallbackTimer = setTimeout(() => {
      revealFallbackTimer = null
      revealMiniTimerWindow(created)
    }, 900)
    return true
  }
  if (!win.isVisible()) {
    win.showInactive()
    notifyVisibility()
  }
  return true
}

export function hideMiniTimerWindow(): boolean {
  desiredVisible = false
  clearRevealFallback()
  const win = getMiniTimerWindow()
  if (!win) return false
  if (win.isVisible()) {
    win.hide()
    notifyVisibility()
  }
  return true
}

export function toggleMiniTimerWindow(): boolean {
  if (isMiniTimerVisible()) {
    hideMiniTimerWindow()
    return false
  }
  return showMiniTimerWindow()
}

export function isMiniTimerVisible(): boolean {
  const win = getMiniTimerWindow()
  return Boolean(win && win.isVisible())
}

export function pushMiniTimerSnapshot(snapshot: PomodoroRuntimeSnapshot): void {
  const win = getMiniTimerWindow()
  if (!win || win.webContents.isDestroyed()) return
  win.webContents.send('frond:pomodoro:mini:update', snapshot)
}

export function disposeMiniTimerWindow(): void {
  desiredVisible = false
  clearRevealFallback()
  const win = getMiniTimerWindow()
  if (win) win.destroy()
  miniWindow = null
}
