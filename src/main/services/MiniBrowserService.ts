/**
 * 内置 mini 浏览器：独立小窗（本地工具栏 + WebContentsView 远端页面）。
 *
 * - 工具栏是应用自己的 renderer 路由 `/mini-browser`（复用全局主题/preload）；
 * - 网页内容放在 WebContentsView，关闭远程页面的 Node 能力并拒绝权限请求；
 * - 网页图片右键「另存图片到素材库 / 复制图片链接」由主进程原生菜单承接；
 * - 收藏当前页复用 BookmarkService.addBookmark，入库后广播主窗口刷新。
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  BrowserWindow,
  Menu,
  clipboard,
  nativeTheme,
  session,
  shell,
  WebContentsView,
  type MenuItemConstructorOptions
} from 'electron'
import { is } from '@electron-toolkit/utils'
import {
  DEFAULT_MINI_BROWSER_URL,
  EMPTY_MINI_BROWSER_STATE,
  MINI_BROWSER_PARTITION,
  MINI_BROWSER_TOOLBAR_HEIGHT,
  isHttpUrl,
  normalizeMiniBrowserUrl,
  type MiniBrowserActionResult,
  type MiniBrowserState
} from '@shared/miniBrowser'
import { activeSubdir } from '../modules/libraryRegistry'
import { photoRepository } from '../db/repos/PhotoRepository'
import { getAssetProcessingRef } from './assetProcessingRef'
import { addBookmark } from './BookmarkService'

const MAX_IMAGE_BYTES = 80 * 1024 * 1024
const FETCH_TIMEOUT_MS = 30_000

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/tiff': 'tiff'
}

function resolveWindowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#191a1e' : '#f5f5f7'
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\n\r\t]/g, '_').trim()
}

function fileNameSeedFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const last = parsed.pathname.split('/').filter(Boolean).pop() ?? ''
    let decoded = last
    try {
      decoded = decodeURIComponent(last)
    } catch {
      /* 保留原样 */
    }
    const base = decoded.replace(/\.[a-zA-Z0-9]{2,5}$/, '')
    const clean = sanitizeFileName(base).slice(0, 60)
    return clean || 'mini-browser-image'
  } catch {
    return 'mini-browser-image'
  }
}

function imageExtension(contentType: string, url: string): string {
  if (IMAGE_MIME_EXT[contentType]) return IMAGE_MIME_EXT[contentType]
  try {
    const parsed = new URL(url)
    const match = parsed.pathname.match(/\.([a-zA-Z0-9]{2,5})$/)
    if (match) return match[1].toLowerCase()
  } catch {
    /* ignore */
  }
  return 'png'
}

function decodeDataImageUrl(url: string): { buffer: Buffer; contentType: string } {
  const match = /^data:(image\/[\w.+-]+)(;base64)?,(.*)$/is.exec(url)
  if (!match) throw new Error('不支持的图片地址')
  const contentType = match[1].toLowerCase()
  const isBase64 = Boolean(match[2])
  const payload = match[3] ?? ''
  const buffer = isBase64
    ? Buffer.from(payload.replace(/\s+/g, ''), 'base64')
    : Buffer.from(decodeURIComponent(payload), 'utf8')
  if (buffer.length === 0) throw new Error('图片内容为空')
  return { buffer, contentType }
}

async function readResponseLimited(resp: Response, limit: number): Promise<Buffer> {
  const reader = resp.body?.getReader()
  if (!reader) throw new Error('下载失败：响应体为空')
  const chunks: Buffer[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => {})
      throw new Error('图片超过 80MB 上限')
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

async function fetchImageBuffer(
  imageUrl: string,
  pageUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
  if (imageUrl.startsWith('data:')) return decodeDataImageUrl(imageUrl)
  if (!isHttpUrl(imageUrl)) throw new Error('仅支持 http/https 或 data 图片地址')

  const ses = session.fromPartition(MINI_BROWSER_PARTITION)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const resp = await ses.fetch(imageUrl, {
      signal: controller.signal,
      headers: isHttpUrl(pageUrl) ? { Referer: pageUrl } : undefined
    })
    if (!resp.ok) throw new Error(`下载失败：HTTP ${resp.status}`)
    const contentType = (resp.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (contentType && !contentType.startsWith('image/')) {
      throw new Error(`目标不是图片（${contentType}）`)
    }
    const buffer = await readResponseLimited(resp, MAX_IMAGE_BYTES)
    if (buffer.length === 0) throw new Error('下载失败：图片内容为空')
    return { buffer, contentType }
  } finally {
    clearTimeout(timer)
  }
}

export class MiniBrowserService {
  private win: BrowserWindow | null = null
  private view: WebContentsView | null = null
  private lastError: string | null = null
  private sessionHardened = false

  async open(url?: string): Promise<boolean> {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore()
      this.win.show()
      this.win.focus()
      if (url) await this.navigate(url)
      return true
    }
    this.createWindow(url || DEFAULT_MINI_BROWSER_URL)
    return true
  }

  private createWindow(initialUrl: string): void {
    this.lastError = null
    const win = new BrowserWindow({
      width: 1180,
      height: 820,
      minWidth: 720,
      minHeight: 520,
      show: false,
      autoHideMenuBar: true,
      title: '迷你浏览器',
      backgroundColor: resolveWindowBackground(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: true,
        spellcheck: false,
        webSecurity: true
      }
    })
    this.win = win

    // 工具栏窗口只允许加载应用自身入口，防止被导航到外部页面
    const entryFileUrl = pathToFileURL(join(__dirname, '../renderer/index.html')).toString()
    win.webContents.on('will-navigate', (event, url) => {
      const devUrl = process.env['ELECTRON_RENDERER_URL']
      const allowed =
        (is.dev && devUrl !== undefined && url.startsWith(devUrl)) ||
        url.split('#')[0] === entryFileUrl
      if (!allowed) event.preventDefault()
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed()) win.webContents.setZoomLevel(0)
    })

    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
        partition: MINI_BROWSER_PARTITION
      }
    })
    this.view = view
    win.contentView.addChildView(view)
    this.hardenRemoteSession()
    this.bindViewEvents(win, view)
    this.layoutView()
    win.on('resize', () => this.layoutView())
    win.on('maximize', () => this.layoutView())
    win.on('unmaximize', () => this.layoutView())
    win.on('enter-full-screen', () => this.layoutView())
    win.on('leave-full-screen', () => this.layoutView())
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show()
    })
    win.on('closed', () => {
      if (!view.webContents.isDestroyed()) view.webContents.close()
      this.view = null
      this.win = null
    })

    void this.loadChromeRoute(win)
    void this.loadRemoteUrl(initialUrl)
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) win.show()
    }, 1000)
  }

  private loadChromeRoute(win: BrowserWindow): Promise<void> {
    const route = '/mini-browser'
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      return win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${route}`)
    }
    return win.loadFile(join(__dirname, '../renderer/index.html'), { hash: route })
  }

  private hardenRemoteSession(): void {
    if (this.sessionHardened) return
    this.sessionHardened = true
    const ses = session.fromPartition(MINI_BROWSER_PARTITION)
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.on('will-download', (event) => event.preventDefault())
  }

  private bindViewEvents(win: BrowserWindow, view: WebContentsView): void {
    const wc = view.webContents
    wc.setWindowOpenHandler(({ url }) => {
      if (isHttpUrl(url)) void this.loadRemoteUrl(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event, url) => {
      if (!isHttpUrl(url)) event.preventDefault()
    })

    wc.on('did-start-loading', () => {
      this.lastError = null
      this.publishState(win)
    })
    wc.on('did-stop-loading', () => this.publishState(win))
    wc.on('did-navigate', () => {
      this.lastError = null
      this.publishState(win)
    })
    wc.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (isMainFrame) this.publishState(win)
    })
    wc.on('page-title-updated', (_event, title) => {
      win.setTitle(title ? `${title} - 迷你浏览器` : '迷你浏览器')
      this.publishState(win)
    })
    wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      this.lastError = `页面加载失败（${code}）：${description}`
      this.publishState(win)
    })
    wc.on('render-process-gone', (_event, details) => {
      this.lastError = `页面进程异常退出：${details.reason}`
      this.publishState(win)
    })
    wc.on('context-menu', (_event, params) => {
      this.showContextMenu(win, params)
    })
  }

  private layoutView(): void {
    if (!this.win || this.win.isDestroyed() || !this.view) return
    const [width, height] = this.win.getContentSize()
    this.view.setBounds({
      x: 0,
      y: MINI_BROWSER_TOOLBAR_HEIGHT,
      width: Math.max(0, width),
      height: Math.max(0, height - MINI_BROWSER_TOOLBAR_HEIGHT)
    })
  }

  private showContextMenu(win: BrowserWindow, params: Electron.ContextMenuParams): void {
    const template: MenuItemConstructorOptions[] = []
    if (params.mediaType === 'image' && params.srcURL) {
      template.push(
        {
          label: '另存图片到素材库',
          click: () => {
            void this.saveImageToLibrary(params.srcURL, params.pageURL)
          }
        },
        {
          label: '复制图片链接',
          click: () => clipboard.writeText(params.srcURL)
        },
        { type: 'separator' }
      )
    }
    if (params.linkURL) {
      template.push(
        {
          label: '在新页面打开链接',
          click: () => {
            if (isHttpUrl(params.linkURL)) void this.loadRemoteUrl(params.linkURL)
          }
        },
        {
          label: '复制链接地址',
          click: () => clipboard.writeText(params.linkURL)
        },
        { type: 'separator' }
      )
    }
    if (params.selectionText.trim()) {
      template.push(
        {
          label: '复制选中文字',
          click: () => clipboard.writeText(params.selectionText)
        },
        { type: 'separator' }
      )
    }
    template.push(
      { label: '后退', enabled: this.canGoBack(), click: () => this.back() },
      { label: '前进', enabled: this.canGoForward(), click: () => this.forward() },
      { label: '刷新', click: () => this.reload() },
      { type: 'separator' },
      { label: '收藏当前页到素材库', click: () => void this.bookmarkCurrent() },
      {
        label: '在系统浏览器中打开',
        click: () => {
          const url = this.currentUrl()
          if (url && isHttpUrl(url)) void shell.openExternal(url)
        }
      }
    )
    Menu.buildFromTemplate(template).popup({ window: win })
  }

  private currentUrl(): string {
    if (!this.view || this.view.webContents.isDestroyed()) return ''
    return this.view.webContents.getURL()
  }

  private canGoBack(): boolean {
    if (!this.view || this.view.webContents.isDestroyed()) return false
    return this.view.webContents.navigationHistory.canGoBack()
  }

  private canGoForward(): boolean {
    if (!this.view || this.view.webContents.isDestroyed()) return false
    return this.view.webContents.navigationHistory.canGoForward()
  }

  getState(): MiniBrowserState {
    if (!this.view || this.view.webContents.isDestroyed()) {
      return { ...EMPTY_MINI_BROWSER_STATE, error: this.lastError }
    }
    const wc = this.view.webContents
    return {
      url: wc.getURL(),
      title: wc.getTitle(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading(),
      error: this.lastError
    }
  }

  private publishState(win: BrowserWindow | null = this.win): void {
    if (!win || win.isDestroyed()) return
    win.webContents.send('miniBrowser:state', this.getState())
  }

  private async loadRemoteUrl(url: string): Promise<void> {
    if (!this.view || this.view.webContents.isDestroyed()) return
    this.lastError = null
    try {
      await this.view.webContents.loadURL(url)
    } catch (error) {
      // ERR_ABORTED（新导航打断旧导航）不当作错误
      if (!/ERR_ABORTED|\(-3\)/.test(String(error))) {
        this.lastError = `页面加载失败：${(error as Error).message}`
      }
      this.publishState()
    }
  }

  async navigate(input: string): Promise<MiniBrowserState> {
    const normalized = normalizeMiniBrowserUrl(input)
    if (!normalized) {
      this.lastError = '仅支持 http/https 链接'
      this.publishState()
      return this.getState()
    }
    await this.loadRemoteUrl(normalized)
    return this.getState()
  }

  back(): void {
    if (!this.view || !this.canGoBack()) return
    this.view.webContents.navigationHistory.goBack()
  }

  forward(): void {
    if (!this.view || !this.canGoForward()) return
    this.view.webContents.navigationHistory.goForward()
  }

  reload(): void {
    if (!this.view || this.view.webContents.isDestroyed()) return
    this.lastError = null
    this.view.webContents.reload()
  }

  stop(): void {
    if (!this.view || this.view.webContents.isDestroyed()) return
    this.view.webContents.stop()
  }

  async openExternal(url: string): Promise<void> {
    if (isHttpUrl(url)) await shell.openExternal(url)
  }

  async saveImageToLibrary(imageUrl: string, pageUrl = ''): Promise<void> {
    try {
      const { buffer, contentType } = await fetchImageBuffer(imageUrl, pageUrl)
      const dir = activeSubdir('mini-browser')
      mkdirSync(dir, { recursive: true })
      const ext = imageExtension(contentType, imageUrl)
      const fileName = `${fileNameSeedFromUrl(imageUrl)}.${ext}`
      const filePath = join(
        dir,
        `${Date.now()}_${randomUUID().slice(0, 8)}_${sanitizeFileName(fileName)}`
      )
      writeFileSync(filePath, buffer)
      const photo = photoRepository.addPhoto(filePath, {
        fileSize: buffer.length,
        source: 'browser',
        sourceUrl: pageUrl || imageUrl
      })
      getAssetProcessingRef()?.enqueue(photo.id)
      this.broadcastImported(photo.id, filePath)
      this.sendActionResult({ action: 'save-image', ok: true, message: fileName })
    } catch (error) {
      const message = (error as Error).message || '保存图片失败'
      this.sendActionResult({ action: 'save-image', ok: false, message })
    }
  }

  async bookmarkCurrent(): Promise<{ ok: boolean; photoId?: string; error?: string }> {
    const url = this.currentUrl()
    if (!url || !isHttpUrl(url)) {
      const error = '当前页面不是可收藏的 http/https 链接'
      this.sendActionResult({ action: 'bookmark', ok: false, message: error })
      return { ok: false, error }
    }
    try {
      const title = this.view?.webContents.getTitle() || undefined
      const photo = await addBookmark(url, title)
      this.broadcastImported(photo.id, photo.filePath)
      this.sendActionResult({ action: 'bookmark', ok: true, message: '已收藏到素材库' })
      return { ok: true, photoId: photo.id }
    } catch (error) {
      const message = (error as Error).message || '收藏失败'
      this.sendActionResult({ action: 'bookmark', ok: false, message })
      return { ok: false, error: message }
    }
  }

  private broadcastImported(photoId: string, filePath: string): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || win === this.win) continue
      win.webContents.send('miniBrowser:imported', { photoId, filePath })
    }
  }

  private sendActionResult(result: MiniBrowserActionResult): void {
    if (!this.win || this.win.isDestroyed()) return
    this.win.webContents.send('miniBrowser:actionResult', result)
  }

  dispose(): void {
    if (this.win && !this.win.isDestroyed()) this.win.close()
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close()
    this.view = null
    this.win = null
  }
}

export const miniBrowserService = new MiniBrowserService()
