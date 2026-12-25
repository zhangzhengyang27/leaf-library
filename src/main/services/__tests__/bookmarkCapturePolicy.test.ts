// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  BOOKMARK_CAPTURE_PARTITION,
  bookmarkCaptureWebPreferences,
  isAllowedBookmarkNavigation,
  isTrackerHost,
  shouldBlockCaptureRequest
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

  it('C-05 第三方脚本/图片与常见追踪域被拦，同源资源保留', () => {
    expect(isTrackerHost('www.google-analytics.com')).toBe(true)
    expect(isTrackerHost('cdn.example.com')).toBe(false)
    expect(
      shouldBlockCaptureRequest('example.com', 'https://cdn.example.com/photo.jpg', 'image')
    ).toBe(true)
    expect(
      shouldBlockCaptureRequest('example.com', 'https://cdn.example.com/app.js', 'script')
    ).toBe(true)
    expect(shouldBlockCaptureRequest('example.com', 'https://example.com/app.js', 'script')).toBe(
      false
    )
    expect(shouldBlockCaptureRequest('example.com', 'https://example.com/photo.jpg', 'image')).toBe(
      false
    )
    expect(
      shouldBlockCaptureRequest('example.com', 'https://www.google-analytics.com/collect', 'image')
    ).toBe(true)
    expect(shouldBlockCaptureRequest('example.com', 'file:///etc/passwd', 'other')).toBe(true)
  })
})
