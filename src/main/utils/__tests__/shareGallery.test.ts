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
    expect(html).not.toContain('id="leaf-gate"')
    expect(html).not.toContain('class="locked"')
  })

  it('标题/文件名中的 HTML 被转义，不能注入脚本', () => {
    const html = buildShareGalleryHtml([
      { src: 'x" onerror="alert(1).jpg', title: '<script>alert(1)</script>' }
    ])
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&quot; onerror=&quot;')
  })

  it('密码只落 PBKDF2 派生值，不出现明文，默认锁定', () => {
    const html = buildShareGalleryHtml([{ src: 'a.jpg', title: 'A' }], { password: 's3cret!' })
    expect(html).toContain('id="leaf-gate"')
    expect(html).toContain('PBKDF2')
    expect(html).toContain('class="locked"')
    expect(html).not.toContain('s3cret!')
    expect(html).toMatch(/"salt":"[0-9a-f]{32}"/)
    expect(html).toMatch(/"hash":"[0-9a-f]{64}"/)
    expect(html).toMatch(/"iterations":120000/)
  })

  it('有效期写入配置与页面提示；过期分支留在脚本里', () => {
    const expiresAt = Date.now() + 86_400_000
    const html = buildShareGalleryHtml([{ src: 'a.jpg', title: 'A' }], { expiresAt })
    expect(html).toContain(`"expiresAt":${expiresAt}`)
    expect(html).toContain('有效期至')
    expect(html).toContain('此分享已于')
    expect(html).toContain('class="locked"')
  })

  it('水印写进图片容器并转义，不破坏属性', () => {
    const html = buildShareGalleryHtml([{ src: 'a.jpg', title: 'A' }], {
      watermark: '客户预览 "内部" <x>'
    })
    expect(html).toContain('class="thumb"')
    expect(html).toContain('data-watermark="客户预览 &quot;内部&quot; &lt;x&gt;"')
    expect(html).toContain('图片含水印')
  })

  it('密码 + 有效期 + 水印可叠加，页脚提示不是文件加密', () => {
    const html = buildShareGalleryHtml([{ src: 'a.jpg', title: 'A' }], {
      password: 'abcd',
      expiresAt: Date.now() + 86_400_000,
      watermark: '预览'
    })
    expect(html).toContain('密码保护')
    expect(html).toContain('有效期至')
    expect(html).toContain('图片含水印')
    expect(html).toContain('图片文件本身未加密')
  })

  it('评论入口与 sidecar 导出都在，评论内容不会拼进 HTML', () => {
    const html = buildShareGalleryHtml([{ src: 'a.jpg', title: 'A' }])
    expect(html).toContain('data-comments-for="a.jpg"')
    expect(html).toContain('data-comment-src="a.jpg"')
    expect(html).toContain('id="export-comments"')
    expect(html).toContain('leaf-comments.json')
    expect(html).toContain('textContent')
  })
})
