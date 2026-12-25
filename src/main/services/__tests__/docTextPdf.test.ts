import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { extractTextDetailed } from '../DocTextService'

/** 手写最小 PDF（无压缩流），不引额外 PDF 生成依赖 */
function buildPdf(text: string | null): Buffer {
  const stream = text ? `BT /F1 24 Tf 72 700 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET` : ''
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ]
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(body))
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(body)
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

describe('D-13 PDF 正文边界', () => {
  it('有文本层的 PDF 抽出正文，不判扫描件', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-pdf-text-'))
    try {
      const p = join(dir, 'text.pdf')
      writeFileSync(p, buildPdf('Quarterly revenue grew 18 percent'))
      const r = await extractTextDetailed(p)
      expect(r.text).toContain('Quarterly revenue grew 18 percent')
      expect(r.pages).toBe(1)
      expect(r.scanned).toBe(false)
      expect(r.encrypted).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('无文本层判扫描件；OCR 关闭时不阻塞、仍返回页数', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-pdf-scan-'))
    try {
      const p = join(dir, 'blank.pdf')
      writeFileSync(p, buildPdf(null))
      const r = await extractTextDetailed(p)
      expect(r.text).toBe('')
      expect(r.pages).toBe(1)
      expect(r.scanned).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
