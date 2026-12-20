/**
 * Leaf × Frond · 专注护盾遮罩窗口
 *
 * 全屏置顶透明遮罩，由 FocusShieldService 命中的应用/网站信息驱动：
 * - 渲染层通过 frond:shield:currentInfo / onInfo 订阅命中详情
 * - 「放行 60 秒」由 FocusShieldService.temporaryAllow() 处理并关闭遮罩
 * - 启动器手动 show/hide/toggle 仍保留（无命中信息时显示通用专注文案）
 */
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { log } from '../../services/LogService'
import type { ShieldHitInfo } from '@shared/frond/focusShield'

let shieldWindow: BrowserWindow | null = null
let currentInfo: ShieldHitInfo | null = null

function shieldEntryUrl(): string {
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/shield.html`
  }
  return pathToFileURL(join(__dirname, '../renderer/shield.html')).toString()
}

function sendInfo(win: BrowserWindow): void {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send('frond:shield:info', currentInfo)
}

function createShieldWindow(): BrowserWindow {
  const win = new BrowserWindow({
    fullscreen: true,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    fullscreenable: false,
    hasShadow: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      webSecurity: true
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const allowed = pathToFileURL(join(__dirname, '../renderer/shield.html')).toString()
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const ok =
      (is.dev && devUrl !== undefined && url.startsWith(devUrl)) || url.split('#')[0] === allowed
    if (!ok) event.preventDefault()
  })
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    win.show()
    win.focus()
    sendInfo(win)
  })
  win.on('closed', () => {
    shieldWindow = null
  })
  void win.loadURL(shieldEntryUrl()).catch((error) => {
    log.error('frond-shield', 'load shield.html failed', error)
    if (!win.isDestroyed()) win.destroy()
    shieldWindow = null
  })
  return win
}

export function getShieldWindow(): BrowserWindow | null {
  return shieldWindow && !shieldWindow.isDestroyed() ? shieldWindow : null
}

export function getShieldInfo(): ShieldHitInfo | null {
  return currentInfo
}

export function updateShieldInfo(info: ShieldHitInfo | null): void {
  currentInfo = info
  const win = getShieldWindow()
  if (win) sendInfo(win)
}

export function showShield(info?: ShieldHitInfo | null): boolean {
  if (info !== undefined) currentInfo = info
  let win = getShieldWindow()
  if (!win) {
    shieldWindow = createShieldWindow()
    win = shieldWindow
    return true
  }
  sendInfo(win)
  if (!win.isVisible()) win.show()
  win.focus()
  return true
}

export function hideShield(): boolean {
  currentInfo = null
  const win = getShieldWindow()
  if (!win) return false
  win.close()
  return true
}

export function isShieldVisible(): boolean {
  return Boolean(getShieldWindow()?.isVisible())
}

export function toggleShield(): boolean {
  if (isShieldVisible()) return hideShield()
  return showShield()
}

export function disposeShield(): void {
  currentInfo = null
  const win = getShieldWindow()
  if (win) win.destroy()
  shieldWindow = null
}
