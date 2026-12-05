/**
 * 贴图窗工厂（frameless + 置顶 + skipTaskbar）。
 * 截图交互已整体交给 electron-screenshots（见 services/ScreenshotService），
 * 本模块只保留 Leaf 自己的贴图小窗：payload(dataURL) 存内存 Map，pin 页取回。
 */
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import { clampToWorkArea } from '../utils/pinBounds'

interface PinPayload {
  dataUrl: string
  width: number
  height: number
}

const pinWindows = new Map<string, BrowserWindow>()
const pinPayloads = new Map<string, PinPayload>()

export function createPinWindow(payload: PinPayload): string {
  const id = uuidv4()
  const width = Math.max(60, Math.min(payload.width, 1200))
  const height = Math.max(60, Math.min(payload.height, 900))
  // C-12：贴图先出现在鼠标所在显示器中央，而不是默认主屏左上角
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const x = Math.round(wa.x + (wa.width - width) / 2)
  const y = Math.round(wa.y + (wa.height - height) / 2)
  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    show: false,
    frame: false,
    skipTaskbar: true,
    resizable: true,
    hasShadow: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      spellcheck: false
    }
  })
  win.setMenu(null)
  win.setMinimumSize(60, 60)
  win.setAlwaysOnTop(true, process.platform === 'darwin' ? 'floating' : 'screen-saver')
  // C-12：macOS 全屏应用上方也能看到贴图；Windows 由 topmost 层处理
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  // C-12：跨屏拖动时按落点显示器工作区夹紧，避免整窗被拖到屏幕外找不回来
  win.on('will-move', (event, newBounds) => {
    const display = screen.getDisplayMatching(newBounds)
    const clamped = clampToWorkArea(
      newBounds.x,
      newBounds.y,
      newBounds.width,
      newBounds.height,
      display.workArea
    )
    if (clamped.x !== newBounds.x || clamped.y !== newBounds.y) {
      event.preventDefault()
      win.setBounds({ ...newBounds, ...clamped })
    }
  })
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}/capture.html#pin?pid=${id}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/capture.html'), { hash: `pin?pid=${id}` })
  }
  win.once('ready-to-show', () => win.show())
  pinWindows.set(id, win)
  pinPayloads.set(id, payload)
  win.once('closed', () => {
    pinWindows.delete(id)
    pinPayloads.delete(id)
  })
  return id
}

export function getPinPayload(id: string): PinPayload | null {
  return pinPayloads.get(id) ?? null
}

export function closePinWindow(id: string): void {
  const win = pinWindows.get(id)
  if (win && !win.isDestroyed()) win.destroy()
  pinWindows.delete(id)
  pinPayloads.delete(id)
}

/** 主进程退出时统一回收 */
export function closeAllCaptureWindows(): void {
  for (const [, win] of pinWindows) if (!win.isDestroyed()) win.destroy()
  pinWindows.clear()
  pinPayloads.clear()
}
