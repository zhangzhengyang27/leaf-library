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
