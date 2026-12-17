/**
 * F-10：20 个 PDF 边界样本矩阵。
 * 覆盖页数、横版/超宽/超小页、CJK、矢量、旋转、书签/链接/表单、透明、加密。
 * 加密样本同时验证「无密码被拒 / 有密码可渲染」；CJK 额外验证文本层。
 */
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getPdfjsDistRoot } from '../../utils/pdfjsResources'
import { renderPdfPagePngBuffer } from '../PdfRasterizer'

const DIR = join(process.cwd(), 'e2e', 'fixtures', 'pdf-matrix')
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

const CASES: Array<{ file: string; pages: number }> = [
  { file: '01-basic.pdf', pages: 1 },
  { file: '02-multipage.pdf', pages: 3 },
  { file: '03-20pages.pdf', pages: 20 },
  { file: '04-landscape.pdf', pages: 1 },
  { file: '05-cjk.pdf', pages: 1 },
  { file: '06-large-page.pdf', pages: 1 },
  { file: '07-vector.pdf', pages: 1 },
  { file: '08-rotated.pdf', pages: 1 },
  { file: '09-tiny.pdf', pages: 1 },
  { file: '10-mixed-size.pdf', pages: 4 },
  { file: '11-bookmarks.pdf', pages: 3 },
  { file: '12-link.pdf', pages: 1 },
  { file: '13-form.pdf', pages: 1 },
  { file: '14-alpha.pdf', pages: 1 },
  { file: '15-dashed.pdf', pages: 1 },
  { file: '16-50pages.pdf', pages: 50 },
  { file: '17-metadata.pdf', pages: 1 },
  { file: '20-wide.pdf', pages: 1 }
]

describe.skipIf(!existsSync(DIR))('F-10 PDF 矩阵', () => {
  for (const c of CASES) {
    it(`${c.file}：${c.pages} 页，首页可栅格化`, async () => {
      const file = join(DIR, c.file)
      expect(existsSync(file)).toBe(true)
      const r = await renderPdfPagePngBuffer(file, 1, 512)
      expect(r.pageCount).toBe(c.pages)
      expect(r.width).toBeGreaterThan(0)
      expect(r.height).toBeGreaterThan(0)
      expect(r.buffer.subarray(0, 4)).toEqual(PNG_SIG)
      expect(r.buffer.length).toBeGreaterThan(100)
    })
  }

  it('18-encrypted-user.pdf：无密码拒绝，正确密码可渲染', async () => {
    const file = join(DIR, '18-encrypted-user.pdf')
    await expect(renderPdfPagePngBuffer(file, 1, 512)).rejects.toThrow()
    const r = await renderPdfPagePngBuffer(file, 1, 512, 'leaf123')
    expect(r.pageCount).toBe(1)
    expect(r.buffer.subarray(0, 4)).toEqual(PNG_SIG)
  })

  it('19-encrypted-owner.pdf：仅 owner 密码时可无密码打开', async () => {
    const r = await renderPdfPagePngBuffer(join(DIR, '19-encrypted-owner.pdf'), 1, 512)
    expect(r.pageCount).toBe(1)
    expect(r.buffer.subarray(0, 4)).toEqual(PNG_SIG)
  })

  it('05-cjk.pdf：文本层含中文（CJK 字体可解析）', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const root = getPdfjsDistRoot()
    const task = pdfjs.getDocument({
      data: new Uint8Array(
        await (await import('node:fs/promises')).readFile(join(DIR, '05-cjk.pdf'))
      ),
      useSystemFonts: true,
      cMapUrl: root ? `${join(root, 'cmaps')}/` : undefined,
      standardFontDataUrl: root ? `${join(root, 'standard_fonts')}/` : undefined
    })
    const doc = await task.promise
    try {
      const page = await doc.getPage(1)
      const text = await page.getTextContent()
      const joined = text.items.map((i) => ('str' in i ? i.str : '')).join('')
      expect(joined).toContain('中文')
    } finally {
      await task.destroy().catch(() => {})
    }
  })
})
