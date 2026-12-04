// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  BOOKMARK_CAPTURE_PARTITION,
  bookmarkCaptureWebPreferences,
  isAllowedBookmarkNavigation
} from '../bookmarkCapturePolicy'

describe('I-12 bookmark offscreen hardening policy', () => {
  it('sandbox/contextIsolation 全开，Node/webview/插件全关，使用独立内存分区', () => {
    const p = bookmarkCaptureWebPreferences()
    expect(p).toMatchObject({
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
      plugins: false
    })
  })

  it('只允许同主机 http(s) 导航；跨主机/非 http 协议/坏 URL 全部拒绝', () => {
    expect(isAllowedBookmarkNavigation('https://example.com/a', 'https://example.com/b')).toBe(true)
    expect(isAllowedBookmarkNavigation('https://example.com/a', 'http://example.com/b')).toBe(true)
    expect(isAllowedBookmarkNavigation('https://example.com/a', 'https://evil.com/b')).toBe(false)
    expect(isAllowedBookmarkNavigation('https://example.com/a', 'file:///etc/passwd')).toBe(false)
    expect(isAllowedBookmarkNavigation('https://example.com/a', 'javascript:alert(1)')).toBe(false)
    expect(isAllowedBookmarkNavigation('not a url', 'https://example.com')).toBe(false)
  })
})
