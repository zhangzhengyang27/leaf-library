import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MINI_BROWSER_URL,
  isHttpUrl,
  miniBrowserAddressText,
  normalizeMiniBrowserUrl
} from '../miniBrowser'

describe('mini 浏览器 URL 归一化', () => {
  it('完整 http(s) URL 保持规范化输出', () => {
    expect(normalizeMiniBrowserUrl('https://example.com/a b')).toBe('https://example.com/a%20b')
    expect(normalizeMiniBrowserUrl('http://localhost:3000/path')).toBe('http://localhost:3000/path')
  })

  it('域名补全协议，localhost 用 http', () => {
    expect(normalizeMiniBrowserUrl('example.com/path')).toBe('https://example.com/path')
    expect(normalizeMiniBrowserUrl('localhost:5173')).toBe('http://localhost:5173/')
    expect(normalizeMiniBrowserUrl('127.0.0.1:8080/a')).toBe('http://127.0.0.1:8080/a')
  })

  it('普通文本走搜索', () => {
    expect(normalizeMiniBrowserUrl('猫 素材')).toBe(
      `https://www.bing.com/search?q=${encodeURIComponent('猫 素材')}`
    )
    expect(normalizeMiniBrowserUrl('  ')).toBeNull()
  })

  it('拒绝非 http(s) 协议与坏 URL', () => {
    expect(normalizeMiniBrowserUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeMiniBrowserUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeMiniBrowserUrl('ftp://example.com/a')).toBeNull()
    expect(normalizeMiniBrowserUrl('https://')).toBeNull()
  })

  it('isHttpUrl 与地址栏展示辅助', () => {
    expect(isHttpUrl('https://a.com')).toBe(true)
    expect(isHttpUrl('javascript:void(0)')).toBe(false)
    expect(miniBrowserAddressText(DEFAULT_MINI_BROWSER_URL)).toBe('')
    expect(miniBrowserAddressText('https://a.com/x')).toBe('https://a.com/x')
  })
})
