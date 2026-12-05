import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderOfficePreviewHtml } from '../OfficePreviewService'

const DIR = join(process.cwd(), 'e2e/fixtures/office-matrix')

/**
 * F-03：20 个真实文件矩阵（5 docx / 5 xlsx / 5 pptx / rtf / odt / ods / odp / epub / 损坏包）。
 * 生成脚本：`python scripts/make-office-fixtures.py`。
 */
describe('F-03 Office 20 文件矩阵', () => {
  const files = readdirSync(DIR).sort()

  it('夹具齐全且覆盖 8 种格式', () => {
    expect(files.length).toBeGreaterThanOrEqual(20)
    for (const ext of ['.docx', '.xlsx', '.pptx', '.rtf', '.odt', '.ods', '.odp', '.epub']) {
      expect(files.some((f) => f.endsWith(ext))).toBe(true)
    }
  })

  it(
    '至少 18 个文件能转出非空 HTML，损坏包返回可读错误',
    async () => {
      let okCount = 0
      const failures: string[] = []
      for (const name of files) {
        const r = await renderOfficePreviewHtml(join(DIR, name))
        if (r.ok && r.html.trim()) okCount += 1
        else if (name.includes('corrupt')) {
          expect(r.ok).toBe(false)
          if (!r.ok) expect(r.error.length).toBeGreaterThan(0)
        } else {
          failures.push(`${name}: ${r.ok ? 'empty' : r.error}`)
        }
      }
      expect(failures, failures.join('\n')).toEqual([])
      expect(okCount).toBeGreaterThanOrEqual(20)
    },
    120_000
  )
})
