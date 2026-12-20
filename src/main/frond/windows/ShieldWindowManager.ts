/**
 * Leaf × Frond · 专注护盾窗口（占位实现，Phase 3 接入完整护盾策略）
 * - 全屏置顶遮罩、透明无边框、跳过任务栏
 * - Esc 或点击“结束专注”退出；不阻塞系统按键
 */
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { log } from '../../services/LogService'

let shieldWindow: BrowserWindow | null = null

function shieldEntryUrl(): string {
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/shield.html`
  }
  return pathToFileURL(join(__dirname, '../renderer/shield.html')).toString()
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
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      spellcheck: false,
      webSecurity: true
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const allowed = pathToFileURL(join(__dirname, '../renderer/shield.html')).toString()
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const ok =
      (is.dev && devUrl !== undefined && url.startsWith(devUrl)) || url.split('#')[0] === allowed
    if (!ok) event.preventDefault()
  })
  win.on('closed', () => {
    shieldWindow = null
  })
  void win.loadURL(shieldEntryUrl()).catch((error) => {
    log.error('frond-shield', 'load shield.html failed', error)
  })
  return win
}

export function getShieldWindow(): BrowserWindow | null {
  return shieldWindow && !shieldWindow.isDestroyed() ? shieldWindow : null
}

export function showShield(): boolean {
  let win = getShieldWindow()
  if (!win) {
    shieldWindow = createShieldWindow()
    win = shieldWindow
  }
  win.show()
  win.focus()
  return true
}

export function hideShield(): boolean {
  const win = getShieldWindow()
  if (!win) return false
  win.close()
  return true
}

export function toggleShield(): boolean {
  if (getShieldWindow()?.isVisible()) return hideShield()
  return showShield()
}

export function disposeShield(): void {
  const win = getShieldWindow()
  if (win) win.destroy()
  shieldWindow = null
}
