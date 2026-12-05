import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderOfficePreviewHtml } from '../OfficePreviewService'

const dirs: string[] = []

function tempRtf(name: string, body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-office-'))
  dirs.push(dir)
  const p = join(dir, name)
  writeFileSync(p, body)
  return p
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('F-03 OfficePreviewService', () => {
  it('RTF 转出可读 HTML，保留段落与加粗', async () => {
    const p = tempRtf(
      'sample.rtf',
      '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs24 Hello \\b Leaf\\b0\\par Second line.}'
    )
    const r = await renderOfficePreviewHtml(p)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.html).toContain('Hello')
    expect(r.html).toContain('Leaf')
    expect(r.html).toContain('Second line.')
    expect(r.html).not.toContain('<script')
  })

  it('缺失文件返回可读错误而不是抛异常', async () => {
    const r = await renderOfficePreviewHtml(join(tmpdir(), 'definitely-missing-leaf.docx'))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toContain('读取文件失败')
  })

  it('脚本标签被清洗掉（即使源 HTML 带脚本）', async () => {
    const p = tempRtf('safe.rtf', '{\\rtf1\\ansi <script>alert(1)</script> plain}')
    const r = await renderOfficePreviewHtml(p)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.html).not.toContain('<script')
    expect(r.html).toContain('&lt;script&gt;')
  })
})
