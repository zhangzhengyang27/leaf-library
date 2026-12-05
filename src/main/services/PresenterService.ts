/**
 * F-14 · 双屏演示者视图（主进程侧）
 *
 * 主窗口「幻灯片 → 演示者视图」时开一个独立 BrowserWindow（route `/presenter`），
 * 有第二块屏就铺满第二块，单屏则窗口化便于并排查看。它只接收状态、发命令，
 * 不直接写素材，也不共享主窗口的 Vue 状态。
 */
import { BrowserWindow, screen, type Display, type WebContents } from 'electron'
import { createWindow } from '../modules/windows'
import {
  isPresenterCommand,
  sanitizePresenterState,
  type PresenterCommand,
  type PresenterState
} from '@shared/presenter'

let presenterWindow: BrowserWindow | null = null
let opener: WebContents | null = null
let currentState: PresenterState | null = null

function sendState(win: BrowserWindow, state: PresenterState): void {
  if (!win.isDestroyed()) win.webContents.send('presenter:state', state)
}

function pickPresentationDisplay(): Display {
  const displays = screen.getAllDisplays()
  const external = displays.find((d) => !d.internal)
  return external ?? displays[1] ?? displays[0]
}

export interface OpenPresenterResult {
  ok: boolean
  displayCount: number
  fullscreen: boolean
}

export function openPresenter(raw: unknown, sender?: WebContents): OpenPresenterResult {
  currentState = sanitizePresenterState(raw)
  if (sender && !sender.isDestroyed()) opener = sender

  let win = presenterWindow
  if (!win || win.isDestroyed()) {
    win = createWindow('/presenter')
    presenterWindow = win
    win.setTitle('Leaf · 演示者视图')
    win.once('closed', () => {
      presenterWindow = null
      if (opener && !opener.isDestroyed()) opener.send('presenter:closed')
      opener = null
    })
    win.webContents.once('did-finish-load', () => {
      if (currentState) sendState(win!, currentState)
    })
  }

  const displays = screen.getAllDisplays()
  const target = pickPresentationDisplay()
  const fullscreen = displays.length > 1
  if (fullscreen) {
    win.setBounds(target.bounds)
    win.setFullScreen(true)
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (!win.webContents.isLoading()) sendState(win, currentState)
  return { ok: true, displayCount: displays.length, fullscreen }
}

export function updatePresenter(raw: unknown): { ok: boolean } {
  currentState = sanitizePresenterState(raw)
  if (presenterWindow && !presenterWindow.isDestroyed()) {
    sendState(presenterWindow, currentState)
  }
  return { ok: true }
}

export function getPresenterState(): PresenterState | null {
  return currentState
}

export function closePresenter(): { ok: boolean } {
  if (presenterWindow && !presenterWindow.isDestroyed()) presenterWindow.close()
  presenterWindow = null
  currentState = null
  return { ok: true }
}

/** 演示者窗口 → 主窗口：只转发四个白名单命令 */
export function forwardPresenterCommand(raw: unknown): boolean {
  if (!isPresenterCommand(raw)) return false
  const cmd: PresenterCommand = raw
  if (opener && !opener.isDestroyed()) opener.send('presenter:command', cmd)
  if (cmd === 'close') closePresenter()
  return true
}
