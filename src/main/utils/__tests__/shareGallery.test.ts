import { describe, expect, it } from 'vitest'
import { buildShareGalleryHtml } from '../shareGallery'

describe('M-08 share gallery html', () => {
  it('生成图片相对路径、标题、标签与描述', () => {
    const html = buildShareGalleryHtml(
      [{ src: 'a.jpg', title: '海边', description: '日落', tags: ['旅行', '海'] }],
      { title: '客户预览', generatedAt: '2026-12-05' }
    )
    expect(html).toContain('<img src="a.jpg"')
    expect(html).toContain('海边')
    expect(html).toContain('日落')
    expect(html).toContain('旅行')
    expect(html).toContain('客户预览')
    expect(html).toContain('1 项')
  })

  it('标题/文件名中的 HTML 被转义，不能注入脚本', () => {
    const html = buildShareGalleryHtml([
      { src: 'x" onerror="alert(1).jpg', title: '<script>alert(1)</script>' }
    ])
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&quot; onerror=&quot;')
  })
})
