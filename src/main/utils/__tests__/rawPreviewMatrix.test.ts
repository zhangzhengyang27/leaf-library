import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderSystemPreview } from '../systemPreview'
import { isSystemPreviewFile } from '@shared/assetTypes'

/**
 * F-02 · 相机 RAW 内嵌预览矩阵
 *
 * 样本不在仓库（130MB+），先跑 `node scripts/fetch-raw-fixtures.mjs`。
 * 真正的解码走 macOS ImageIO/QuickLook，所以只在 darwin 上执行；
 * Windows/Linux 没有系统 RAW 解码器，跳过而不是伪造成功。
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
const canRun = process.platform === 'darwin' && present.length > 0

describe('RAW 路由（跨平台）', () => {
  it.each(FILES)('%s 走系统预览而不是字母卡', (name) => {
    expect(isSystemPreviewFile(name)).toBe(true)
  })
})

describe.skipIf(!canRun)('RAW 内嵌预览（macOS 系统通路）', () => {
  it.each(present)(
    '%s 能出 ≥1KB 的 PNG',
    async (name) => {
      const dir = mkdtempSync(join(tmpdir(), 'leaf-raw-'))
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
})
