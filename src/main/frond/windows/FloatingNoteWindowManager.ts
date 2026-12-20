/**
 * Leaf × Frond · 浮动笔记小窗
 *
 * - 每个笔记一个独立小窗（note.html?noteId=...），无边框、置顶、可拖动
 * - 复用主 preload（window.api.frond.notes.*），数据读写仍走主进程仓库
 * - 仅允许加载 note.html 自身；window.open 一律拒绝
 */
import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import { log } from '../../services/LogService'

const NOTE_W = 380
const NOTE_H = 460

const windows = new Map<string, BrowserWindow>()

function noteEntryUrl(noteId: string): string {
  const query = `noteId=${encodeURIComponent(noteId)}`
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}/note.html?${query}`
  }
  return `${pathToFileURL(join(__dirname, '../renderer/note.html')).toString()}?${query}`
}

function createNoteWindow(noteId: string): BrowserWindow {
  const win = new BrowserWindow({
    width: NOTE_W,
    height: NOTE_H,
    minWidth: 280,
    minHeight: 240,
    show: false,
    frame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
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
  win.webContents.setWindowOpenHandler((details) => {
    if (details.url.startsWith('https://')) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const allowedPrefix = noteEntryUrl(noteId).split('?')[0]
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const ok =
      (is.dev && devUrl !== undefined && url.startsWith(devUrl)) ||
      url.split('?')[0] === allowedPrefix
    if (!ok) event.preventDefault()
  })

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }
  })
  win.on('closed', () => {
    windows.delete(noteId)
  })

  void win.loadURL(noteEntryUrl(noteId)).catch((error) => {
    log.error('frond-note', 'load note.html failed', error)
  })
  return win
}

export function openFloatingNote(noteId: string): boolean {
  const existing = windows.get(noteId)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return true
  }
  const win = createNoteWindow(noteId)
  windows.set(noteId, win)
  return true
}

export function closeFloatingNote(noteId: string): boolean {
  const win = windows.get(noteId)
  if (!win || win.isDestroyed()) return false
  win.close()
  return true
}

export function closeAllFloatingNotes(): void {
  for (const win of [...windows.values()]) {
    if (!win.isDestroyed()) win.close()
  }
  windows.clear()
}

export function floatingNoteIds(): string[] {
  return [...windows.keys()]
}
