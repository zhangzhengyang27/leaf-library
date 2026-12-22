/**
 * 内置 mini 浏览器共享类型与 URL 归一化（主进程 / 渲染层共用）。
 */
export const MINI_BROWSER_TOOLBAR_HEIGHT = 52
export const DEFAULT_MINI_BROWSER_URL = 'https://www.bing.com/'
export const MINI_BROWSER_PARTITION = 'persist:leaf-mini-browser'

export interface MiniBrowserState {
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  error: string | null
}

export interface MiniBrowserActionResult {
  action: 'save-image' | 'bookmark'
  ok: boolean
  message?: string
}

export const EMPTY_MINI_BROWSER_STATE: MiniBrowserState = {
  url: '',
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: false,
  error: null
}

export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * 地址栏输入归一化：
 * - 显式 http(s) URL 直接校验后返回；
 * - 其他协议（file:// / javascript: / data: 等）一律拒绝（返回 null）；
 * - 形似域名（含 localhost / IPv4 / 带点主机名）补全协议；
 * - 其余文本走 Bing 搜索。
 */
export function normalizeMiniBrowserUrl(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null

  // 先识别 host:port（如 localhost:5173、example.com:8080），避免被误判成自定义协议
  const looksLikeHost =
    /^(localhost|\d{1,3}(?:\.\d{1,3}){3}|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:\/.*)?$/i.test(raw)
  if (looksLikeHost && !/\s/.test(raw)) {
    const useHttp = /^(localhost|\d{1,3}(?:\.\d{1,3}){3})(?::|\/|$)/i.test(raw)
    try {
      return new URL(`${useHttp ? 'http' : 'https'}://${raw}`).toString()
    } catch {
      return null
    }
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    if (!/^https?:\/\//i.test(raw)) return null
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      return parsed.toString()
    } catch {
      return null
    }
  }

  return `https://www.bing.com/search?q=${encodeURIComponent(raw)}`
}

/** 搜索框/工具条展示用：去掉尾部斜杠，空白时显示默认首页 */
export function miniBrowserAddressText(url: string): string {
  if (!url) return ''
  if (url === DEFAULT_MINI_BROWSER_URL) return ''
  return url
}
