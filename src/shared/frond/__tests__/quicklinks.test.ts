import { describe, expect, it } from 'vitest'
import { addQuickLink, isValidQuickLinkTemplate, parseQuickLinks } from '../quicklinks'

describe('parseQuickLinks', () => {
  it('解析合法自定义链接并裁剪首尾空白', () => {
    const raw = JSON.stringify([
      { name: ' 淘宝 ', template: ' https://s.taobao.com/search?q={q} ' },
      { name: '文档', template: 'https://example.com/docs' }
    ])
    expect(parseQuickLinks(raw)).toEqual([
      { name: '淘宝', template: 'https://s.taobao.com/search?q={q}' },
      { name: '文档', template: 'https://example.com/docs' }
    ])
  })

  it('丢弃非法 JSON、非数组与非 http/https 项', () => {
    expect(parseQuickLinks(null)).toEqual([])
    expect(parseQuickLinks('{bad')).toEqual([])
    expect(parseQuickLinks(JSON.stringify({ name: 'x', template: 'https://a.com' }))).toEqual([])
    expect(
      parseQuickLinks(
        JSON.stringify([
          { name: '', template: 'https://a.com' },
          { name: '脚本', template: 'javascript:alert(1)' },
          { name: '本地', template: 'file:///etc/passwd' },
          { name: 123, template: 'https://b.com' },
          { name: '可用', template: 'http://intranet.local/' }
        ])
      )
    ).toEqual([{ name: '可用', template: 'http://intranet.local/' }])
  })
})

describe('addQuickLink', () => {
  it('校验空名称、非法模板、同名与重复模板', () => {
    const existing = [{ name: '淘宝', template: 'https://s.taobao.com/search?q={q}' }]
    expect(addQuickLink(existing, '  ', 'https://a.com')).toEqual({ ok: false, reason: 'empty-name' })
    expect(addQuickLink(existing, 'X', 'ftp://a.com')).toEqual({
      ok: false,
      reason: 'invalid-template'
    })
    expect(addQuickLink(existing, '淘宝', 'https://x.com')).toEqual({
      ok: false,
      reason: 'duplicate'
    })
    expect(addQuickLink(existing, '淘宝副本', existing[0]!.template)).toEqual({
      ok: false,
      reason: 'duplicate'
    })
  })

  it('追加裁剪后的新链接且不修改原数组', () => {
    const existing = [{ name: '淘宝', template: 'https://s.taobao.com/search?q={q}' }]
    const res = addQuickLink(existing, ' 京东 ', ' https://search.jd.com/Search?keyword={q} ')
    expect(res).toEqual({
      ok: true,
      next: [
        existing[0],
        { name: '京东', template: 'https://search.jd.com/Search?keyword={q}' }
      ]
    })
    expect(existing).toHaveLength(1)
  })

  it('模板校验只接受 http/https 域名样式地址', () => {
    expect(isValidQuickLinkTemplate('https://example.com/a?q={q}')).toBe(true)
    expect(isValidQuickLinkTemplate('http://localhost:8080')).toBe(true)
    expect(isValidQuickLinkTemplate('https://')).toBe(false)
    expect(isValidQuickLinkTemplate('javascript:alert(1)')).toBe(false)
  })
})