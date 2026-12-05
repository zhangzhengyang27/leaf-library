/**
 * I-12：书签 offscreen 抓取的进程级硬化策略。
 *
 * 书签抓取会把任意公网页面加载进 Electron 渲染进程；只做 URL 校验不够，
 * 必须在 webPreferences 与会话层同时收紧：
 * - sandbox / contextIsolation / 禁 Node / 禁 webview / 禁插件
 * - 独立内存分区，不共享主窗口 cookie
 * - 禁权限、禁下载、禁新窗口；只允许同主机 http(s) 顶层导航
 */
import type { WebPreferences } from 'electron'

export const BOOKMARK_CAPTURE_PARTITION = 'bookmark-capture'

export function bookmarkCaptureWebPreferences(): WebPreferences {
  return {
    offscreen: true,
    partition: BOOKMARK_CAPTURE_PARTITION,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    plugins: false,
    spellcheck: false
  }
}

/** 只允许同主机、http(s) 的顶层导航/重定向。 */
export function isAllowedBookmarkNavigation(initialUrl: string, target: string): boolean {
  try {
    const a = new URL(initialUrl)
    const b = new URL(target)
    if (a.protocol !== 'http:' && a.protocol !== 'https:') return false
    if (b.protocol !== 'http:' && b.protocol !== 'https:') return false
    return a.hostname === b.hostname
  } catch {
    return false
  }
}

/** C-05：常见追踪/广告域，抓取时整类拦掉（不区分同源/第三方）。 */
const TRACKER_HOSTS = [
  'google-analytics.com',
  'googletagmanager.com',
  'doubleclick.net',
  'facebook.net',
  'connect.facebook.net',
  'hotjar.com',
  'segment.io',
  'segment.com',
  'mixpanel.com',
  'amplitude.com',
  'sentry.io',
  'bugsnag.com',
  'clarity.ms',
  'ads-twitter.com',
  't.co'
]

export function isTrackerHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return TRACKER_HOSTS.some((t) => h === t || h.endsWith(`.${t}`))
}

/**
 * C-05：抓取会话的请求级隐私策略。
 *
 * - 第三方 script/xhr/websocket/subFrame/image 一律拦：页面可见内容仍能渲染，
 *   但统计、广告、指纹脚本与跨站像素拿不到执行/加载机会。
 * - 已知追踪域任意资源类型都拦。
 * - 同源脚本与同源图片保留（否则多数站点首屏渲染不出来）。
 */
export function shouldBlockCaptureRequest(
  pageHost: string,
  requestUrl: string,
  resourceType: string
): boolean {
  try {
    const u = new URL(requestUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return true
    if (isTrackerHost(u.hostname)) return true
    const crossHost = u.hostname !== pageHost
    return (
      crossHost &&
      (resourceType === 'script' ||
        resourceType === 'xhr' ||
        resourceType === 'websocket' ||
        resourceType === 'subFrame' ||
        resourceType === 'image')
    )
  } catch {
    return true
  }
}
