/**
 * 贴图窗工厂（frameless + 置顶 + skipTaskbar）。
 * 截图交互已整体交给 electron-screenshots（见 services/ScreenshotService），
 * 本模块只保留 Leaf 自己的贴图小窗：payload(dataURL) 与位置落盘，重启后恢复。
 */
import { app, BrowserWindow, screen } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import { clampToWorkArea } from '../utils/pinBounds'

interface PinPayload {
  dataUrl: string
  width: number
  height: number
}

interface PersistedPin extends PinPayload {
  id: string
  x: number
  y: number
  savedAt: number
}

interface PinBounds {
  x: number
  y: number
  width: number
  height: number
}

const pinWindows = new Map<string, BrowserWindow>()
const pinPayloads = new Map<string, PinPayload>()
/** 重启恢复上限：贴图是临时视图，不把几十张长期留在磁盘里 */
const MAX_PERSISTED_PINS = 12
const MAX_PERSIST_BYTES = 60 * 1024 * 1024
const MAX_PIN_AGE_MS = 7 * 86_400_000
const PERSIST_FILE = 'pin-windows.json'
let persistTimer: NodeJS.Timeout | null = null
let preserveOnQuit = false
let restoring = false

// 应用正常退出时不要删掉磁盘快照（否则“重启恢复”永远为空）；用户手动关贴图
// 仍然会删。before-quit 早于窗口 closed。
app.on('before-quit', () => {
  preserveOnQuit = true
})

function storePath(): string {
  return join(app.getPath('userData'), PERSIST_FILE)
}

function persistNow(): void {
  if (restoring) return
  try {
    const rows: PersistedPin[] = []
    let total = 0
    for (const [id, payload] of pinPayloads) {
      const win = pinWindows.get(id)
      if (!win || win.isDestroyed() || !payload.dataUrl.startsWith('data:image/')) continue
      const b = win.getBounds()
      const row: PersistedPin = {
        id,
        dataUrl: payload.dataUrl,
        width: payload.width,
        height: payload.height,
        x: b.x,
        y: b.y,
        savedAt: Date.now()
      }
      const bytes = Buffer.byteLength(row.dataUrl)
      if (rows.length >= MAX_PERSISTED_PINS || total + bytes > MAX_PERSIST_BYTES) break
      total += bytes
      rows.push(row)
    }
    const path = storePath()
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(rows), 'utf8')
    renameSync(tmp, path)
  } catch {
    /* 磁盘满/权限等场景不能影响贴图窗本身 */
  }
}

function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = null
    persistNow()
  }, 400)
}

function removePersisted(id: string): void {
  const win = pinWindows.get(id)
  if (win && !win.isDestroyed()) return
  if (preserveOnQuit) return
  // 重写时以当前存活窗口为准；close 事件触发时该窗已从 Map 删除
  persistNow()
}

function spawnPinWindow(id: string, payload: PinPayload, bounds?: PinBounds): string {
  const width = Math.max(60, Math.min(payload.width || bounds?.width || 320, 1200))
  const height = Math.max(60, Math.min(payload.height || bounds?.height || 240, 900))
  // C-12：新贴图先出现在鼠标所在显示器中央；恢复时用上次位置并夹紧工作区
  const wa = bounds
    ? screen.getDisplayMatching({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height
      }).workArea
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const x = bounds
    ? clampToWorkArea(bounds.x, bounds.y, width, height, wa).x
    : Math.round(wa.x + (wa.width - width) / 2)
  const y = bounds
    ? clampToWorkArea(bounds.x, bounds.y, width, height, wa).y
    : Math.round(wa.y + (wa.height - height) / 2)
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
  win.on('move', schedulePersist)
  win.on('resize', schedulePersist)
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}/capture.html#pin?pid=${id}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/capture.html'), { hash: `pin?pid=${id}` })
  }
  win.once('ready-to-show', () => {
    win.show()
    if (!restoring) persistNow()
  })
  pinWindows.set(id, win)
  pinPayloads.set(id, payload)
  win.once('closed', () => {
    pinWindows.delete(id)
    pinPayloads.delete(id)
    removePersisted(id)
  })
  return id
}

export function createPinWindow(payload: PinPayload): string {
  return spawnPinWindow(uuidv4(), payload)
}

export function getPinPayload(id: string): PinPayload | null {
  return pinPayloads.get(id) ?? null
}

/** C-12：应用启动后恢复上次退出时仍开着的贴图（最多 12 张、7 天内） */
export function restorePinWindows(): void {
  const path = storePath()
  if (!existsSync(path)) return
  let rows: unknown
  try {
    rows = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return
  }
  if (!Array.isArray(rows)) return
  const now = Date.now()
  let restored = 0
  restoring = true
  try {
    for (const raw of rows) {
      if (restored >= MAX_PERSISTED_PINS) break
      if (!raw || typeof raw !== 'object') continue
      const row = raw as Partial<PersistedPin>
      if (
        typeof row.id !== 'string' ||
        !row.id ||
        typeof row.dataUrl !== 'string' ||
        !row.dataUrl.startsWith('data:image/') ||
        typeof row.x !== 'number' ||
        typeof row.y !== 'number' ||
        typeof row.width !== 'number' ||
        typeof row.height !== 'number' ||
        typeof row.savedAt !== 'number' ||
        now - row.savedAt > MAX_PIN_AGE_MS
      ) {
        continue
      }
      spawnPinWindow(
        row.id,
        { dataUrl: row.dataUrl, width: row.width, height: row.height },
        { x: row.x, y: row.y, width: row.width, height: row.height }
      )
      restored += 1
    }
  } finally {
    restoring = false
  }
  if (restored === 0) {
    try {
      writeFileSync(storePath(), '[]', 'utf8')
    } catch {
      /* ignore */
    }
  }
}

export function closePinWindow(id: string): void {
  const win = pinWindows.get(id)
  if (win && !win.isDestroyed()) win.destroy()
  pinWindows.delete(id)
  pinPayloads.delete(id)
  removePersisted(id)
}

/** 主进程退出时统一回收 */
export function closeAllCaptureWindows(): void {
  preserveOnQuit = true
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  persistNow()
  for (const [, win] of pinWindows) if (!win.isDestroyed()) win.destroy()
  pinWindows.clear()
  pinPayloads.clear()
}
