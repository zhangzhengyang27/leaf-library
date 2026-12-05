import { randomUUID } from 'node:crypto'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, session } from 'electron'
import { photoRepository, type Photo } from '../db/repos/PhotoRepository'
import { getAssetProcessingRef } from './assetProcessingRef'
import { activeSubdir } from '../modules/libraryRegistry'
import { assertPublicUrl } from '../utils/netSafety'
import { normalizeBookmarkUrls } from '@shared/bookmarkBatch'
import { socialPlatformOf } from '@shared/socialPlatform'
import {
  BOOKMARK_CAPTURE_PARTITION,
  bookmarkCaptureWebPreferences,
  isAllowedBookmarkNavigation,
  shouldBlockCaptureRequest
} from './bookmarkCapturePolicy'

/**
 * BookmarkService — 六期书签收集（Karakeep 模式本地化）。
 *
 * addBookmark(url)：
 *   1. fetch 抓 <title>/og:title/og:description（5s 超时，失败不阻塞）
 *   2. offscreen BrowserWindow 打开页面 → capturePage 可见区截图（截图存档）
 *   3. 截图 PNG 落 userData/bookmarks/ 作为素材本体，kind='bookmark' + source_url 入库
 *      （截图走既有图片管线：缩略图/pHash/主色全部复用）
 * 截图失败（加载超时/拒绝连接）→ 占位图兜底，书签仍可用（预览里可点开原链接）。
 */

const TITLE_TIMEOUT = 5_000
const SHOT_TIMEOUT = 12_000

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function pickMeta(html: string, re: RegExp): string | undefined {
  const m = html.match(re)
  return m?.[1]?.trim() ? decodeEntities(m[1].trim()) : undefined
}

/** 抓页面标题/描述/作者；任何失败返回空对象（不阻塞收藏） */
export async function fetchPageMeta(
  url: string
): Promise<{ title?: string; description?: string; author?: string }> {
  try {
    // 重定向逐跳校验 + 流式限长（审查 P2-5 / P3-13）：redirect:'follow' 会在
    // 无校验的情况下跟随到内网目标；text() 全量下载可被超大响应打爆内存
    let current = url
    for (let hop = 0; hop <= 5; hop++) {
      await assertPublicUrl(current)
      const resp = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TITLE_TIMEOUT),
        headers: { 'User-Agent': 'Mozilla/5.0 (desktop) Leaf/1.0 bookmark-archiver' }
      })
      if ([301, 302, 303, 307, 308].includes(resp.status)) {
        const loc = resp.headers.get('location')
        if (!loc) return {}
        current = new URL(loc, current).toString()
        void resp.body?.cancel()
        continue
      }
      if (!resp.ok) return {}
      const html = await readBodyLimited(resp, 200_000)
      const title =
        pickMeta(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
        pickMeta(html, /<title[^>]*>([^<]+)<\/title>/i)
      const description =
        pickMeta(html, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ??
        pickMeta(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
      // C-03：社媒页常见作者字段，按优先级取一个
      const author =
        pickMeta(
          html,
          /<meta[^>]+property=["']og:article:author["'][^>]+content=["']([^"']+)["']/i
        ) ??
        pickMeta(html, /<meta[^>]+name=["']twitter:creator["'][^>]+content=["']([^"']+)["']/i) ??
        pickMeta(html, /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i)
      return { title, description, author }
    }
    return {}
  } catch {
    return {}
  }
}

/** 流式读取响应体，超过 limit 即取消（对齐 ClipServer.downloadImage 的限长写法） */
async function readBodyLimited(resp: Response, limit: number): Promise<string> {
  const reader = resp.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let out = ''
  while (out.length < limit) {
    const { done, value } = await reader.read()
    if (done) break
    out += decoder.decode(value, { stream: true })
  }
  void reader.cancel()
  return out.slice(0, limit)
}

/** 每个 offscreen 窗口对应的顶层站点；请求级隐私策略据此判断同源/第三方。 */
const captureHosts = new Map<number, string>()

/** offscreen 专用会话：权限/下载只收紧一次，避免重复挂监听。 */
let captureSessionHardened = false
function hardenCaptureSession(): void {
  if (captureSessionHardened) return
  captureSessionHardened = true
  const ses = session.fromPartition(BOOKMARK_CAPTURE_PARTITION)
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (event) => event.preventDefault())
  // C-05：第三方脚本/请求与追踪域在会话层拦掉；没有已知页面主机的请求不拦，
  // 避免影响同会话的其他正常加载。
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const pageHost = captureHosts.get(details.webContentsId ?? -1)
    if (!pageHost) return callback({})
    callback({ cancel: shouldBlockCaptureRequest(pageHost, details.url, details.resourceType) })
  })
}

/** offscreen 窗口截图 + 离线 HTML；失败返回 null */
export async function capturePageScreenshot(
  url: string
): Promise<{ png: Buffer; html: string | null } | null> {
  // 代码审查 P0-4：拒绝内网/回环目标，防 SSRF（offscreen 渲染可比 fetch 更危险）
  await assertPublicUrl(url)
  if (!app.isReady()) return null
  let win: BrowserWindow | null = null
  try {
    hardenCaptureSession()
    win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: bookmarkCaptureWebPreferences()
    })
    captureHosts.set(win.webContents.id, new URL(url).hostname)
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-attach-webview', (event) => event.preventDefault())
    // 页面级跳转与重定向同样受限：只允许同主机 http(s)，跨主机一律拦截，
    // 防止公网 URL 经页面跳转把 offscreen 会话引向内网目标。
    const guardNavigation = (event: Electron.Event, target: string): void => {
      if (!isAllowedBookmarkNavigation(url, target)) event.preventDefault()
    }
    win.webContents.on('will-navigate', guardNavigation)
    win.webContents.on('will-redirect', guardNavigation)
    await Promise.race([
      win.loadURL(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error('load timeout')), SHOT_TIMEOUT))
    ])
    await new Promise((r) => setTimeout(r, 1_200)) // 等待首帧渲染完成
    const image = await win.webContents.capturePage()
    if (image.isEmpty()) return null
    // C-04：抓一份 DOM HTML 做离线阅读；脚本由 bookmark:// 响应的 CSP 统一禁掉
    let html: string | null = null
    try {
      const raw = (await win.webContents.executeJavaScript(
        'document.documentElement ? document.documentElement.outerHTML : ""',
        true
      )) as unknown
      if (typeof raw === 'string' && raw.length > 0 && raw.length <= 8 * 1024 * 1024) {
        html = raw
      }
    } catch {
      /* 页面禁止脚本执行时只存截图 */
    }
    return { png: image.toPNG(), html }
  } catch {
    return null
  } finally {
    if (win) captureHosts.delete(win.webContents.id)
    win?.destroy()
  }
}

/** 占位图（截图失败时素材本体仍需是合法图片） */
async function placeholderPng(): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  return sharp({
    create: { width: 600, height: 400, channels: 3, background: { r: 235, g: 238, b: 244 } }
  })
    .png()
    .toBuffer()
}

function sanitizeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\n\r\t]/g, '_').trim()
}

/** 收藏书签；返回入库后的 Photo（缩略图异步生成） */
export async function addBookmark(url: string, title?: string): Promise<Photo> {
  let normalized = url.trim()
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`
  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error('无效 URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http/https 链接')
  }
  // 代码审查 P0-4：解析后 IP 在内网/回环/链路本段则拒绝（防 SSRF）
  await assertPublicUrl(normalized)

  const meta = await fetchPageMeta(normalized)
  const finalTitle =
    sanitizeName(title || meta.title || parsed.hostname).slice(0, 80) || parsed.hostname

  const dir = activeSubdir('bookmarks')
  mkdirSync(dir, { recursive: true })
  const filePath = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}_${finalTitle}.png`)
  const shot = await capturePageScreenshot(normalized)
  const buffer = shot?.png ?? (await placeholderPng())
  writeFileSync(filePath, buffer)

  const photo = photoRepository.addPhoto(filePath, {
    fileSize: statSync(filePath).size,
    source: 'bookmark',
    kind: 'bookmark',
    sourceUrl: normalized,
    // updatePhoto 不持久化 description，必须在入库时带上
    description: [meta.author ? `作者：${meta.author}` : '', meta.description ?? '']
      .filter(Boolean)
      .join('\n')
  })
  // C-04：离线 HTML 按 photoId 命名，bookmark://<id> 直接按约定路径取
  if (shot?.html) {
    try {
      const archiveDir = join(dir, 'archive')
      mkdirSync(archiveDir, { recursive: true })
      writeFileSync(join(archiveDir, `${photo.id}.html`), shot.html, 'utf8')
    } catch {
      /* 离线档写失败不影响截图收藏 */
    }
  }
  // C-03：社媒链接自动打来源标签，之后可按 Instagram/X/小红书筛
  const platform = socialPlatformOf(normalized)
  if (platform) {
    try {
      photoRepository.addTagToPhotos([photo.id], platform.label)
    } catch {
      /* 标签失败不影响收藏 */
    }
  }
  getAssetProcessingRef()?.enqueue(photo.id)
  return photo
}

/** C-02：批量收藏结果（逐条，失败项带原因，便于只重试失败项） */
export interface BookmarkBatchItem {
  url: string
  ok: boolean
  photoId?: string
  error?: string
}

/** C-02：去重 + 只留 http(s)，最多 50 条；空行/注释行忽略 */
export { normalizeBookmarkUrls }

/**
 * C-02：批量收藏。并发 2（每个书签要开一个隐藏 BrowserWindow 截图，再高会抢内存），
 * 逐条失败重试一次；取消只阻止后续条目启动，已在飞的截图会跑完。
 */
export async function addBookmarksBatch(
  raw: string,
  onProgress?: (p: {
    done: number
    total: number
    current?: string
    item?: BookmarkBatchItem
  }) => void,
  shouldCancel?: () => boolean
): Promise<{ items: BookmarkBatchItem[]; cancelled: boolean }> {
  const urls = normalizeBookmarkUrls(raw)
  const items: BookmarkBatchItem[] = []
  let done = 0
  let cursor = 0
  let cancelled = false

  const worker = async (): Promise<void> => {
    while (true) {
      if (shouldCancel?.()) {
        cancelled = true
        return
      }
      const idx = cursor
      cursor += 1
      const url = urls[idx]
      if (!url) return
      onProgress?.({ done, total: urls.length, current: url })
      let item: BookmarkBatchItem
      try {
        const photo = await addBookmark(url)
        item = { url, ok: true, photoId: photo.id }
      } catch (first) {
        try {
          const photo = await addBookmark(url)
          item = { url, ok: true, photoId: photo.id }
        } catch (second) {
          item = {
            url,
            ok: false,
            error: String((second as Error).message || (first as Error).message || '收藏失败')
          }
        }
      }
      items.push(item)
      done += 1
      onProgress?.({ done, total: urls.length, item })
    }
  }

  await Promise.all([worker(), worker()])
  // 并发完成顺序不定，按输入顺序返回
  const byUrl = new Map(items.map((it) => [it.url, it]))
  return {
    items: urls.map((u) => byUrl.get(u) ?? { url: u, ok: false, error: '未执行' }),
    cancelled
  }
}
