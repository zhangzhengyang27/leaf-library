import { describe, expect, it } from 'vitest'
import { normalizeBookmarkUrls } from '../bookmarkBatch'

describe('C-02 批量收藏 URL 清洗', () => {
  it('补 https、去重、忽略空行与注释', () => {
    const out = normalizeBookmarkUrls(`
      https://www.pinterest.com/pin/1/
      www.pinterest.com/pin/1
      # 这是注释
      huaban.com/pins/2
      https://www.artstation.com/artwork/abc
    `)
    expect(out).toEqual([
      'https://www.pinterest.com/pin/1',
      'https://huaban.com/pins/2',
      'https://www.artstation.com/artwork/abc'
    ])
  })

  it('非 http(s) 与坏 URL 被跳过', () => {
    expect(normalizeBookmarkUrls('ftp://x.com/a\njavascript:alert(1)\nnot a url')).toEqual([])
  })

  it('上限 50 条', () => {
    const text = Array.from({ length: 60 }, (_, i) => `https://example.com/${i}`).join('\n')
    expect(normalizeBookmarkUrls(text)).toHaveLength(50)
  })
})
