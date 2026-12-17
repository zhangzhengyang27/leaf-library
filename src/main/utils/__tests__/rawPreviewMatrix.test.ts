import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { renderSystemPreview } from '../systemPreview'
import { extractRawPreview } from '../rawPreview'
import { isSystemPreviewFile } from '@shared/assetTypes'

/**
 * F-02 · 相机 RAW 内嵌预览矩阵
 *
 * 样本不在仓库（130MB+），先跑 `node scripts/fetch-raw-fixtures.mjs`。
 * 主路径是跨平台的“抽内嵌 JPEG”（`rawPreview.ts`），Windows/macOS 都能跑；
 * macOS 额外验证系统 sips/QuickLook 回退。
 */
const DIR = join(process.cwd(), 'e2e', 'fixtures', 'raw-matrix')
const FILES = [
  'Sony-a7III.ARW',
  'Canon-EOS-R.CR3',
  'Nikon-Z6.NEF',
  'Fujifilm-X-T4.RAF',
  'Ricoh-GR-III.DNG',
  'DJI-Mavic-3-Pro.DNG'
]
const present = FILES.filter((f) => existsSync(join(DIR, f)))

describe('RAW 路由（跨平台）', () => {
  it.each(FILES)('%s 走系统预览而不是字母卡', (name) => {
    expect(isSystemPreviewFile(name)).toBe(true)
  })
})

describe.skipIf(present.length === 0)('RAW 内嵌 JPEG 抽取（全平台）', () => {
  it.each(present)(
    '%s 抽出 ≥1KB 的 JPEG，长边 ≤1024',
    async (name) => {
      const dir = mkdtempSync(join(tmpdir(), 'leaf-raw-'))
      const out = join(dir, 'preview.jpg')
      try {
        const r = await extractRawPreview(join(DIR, name), out, 1024)
        expect(r.ok, r.error).toBe(true)
        expect(statSync(out).size).toBeGreaterThan(1024)
        const meta = await sharp(out).metadata()
        expect(meta.format).toBe('jpeg')
        expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1024)
        expect(Math.min(meta.width ?? 0, meta.height ?? 0)).toBeGreaterThan(64)
        // 相机内嵌预览是真实照片，不是纯色/空白
        const stats = await sharp(out).stats()
        expect(stats.channels[0].stdev).toBeGreaterThan(1)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    30_000
  )
})

describe.skipIf(process.platform !== 'darwin' || present.length === 0)(
  'RAW 系统预览回退（macOS）',
  () => {
    it.each(present)(
      '%s 能出 ≥1KB 的 PNG',
      async (name) => {
        const dir = mkdtempSync(join(tmpdir(), 'leaf-raw-sys-'))
        const out = join(dir, 'preview.png')
        try {
          const ok = await renderSystemPreview(join(DIR, name), out, 512)
          expect(ok).toBe(true)
          expect(statSync(out).size).toBeGreaterThan(1024)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      },
      30_000
    )
  }
)
