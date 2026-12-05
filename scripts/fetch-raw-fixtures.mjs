/**
 * F-02 · 相机 RAW 样本下载器（不进 git，按需拉取）
 *
 * 来源：RevelRaw 的 CC0 样本集（byte-identical to raw.pixls.us），
 * GitHub release 直链，单文件 14–32 MB。默认下 6 个：ARW/CR3/NEF/RAF 各 1 + DNG 2。
 *
 * 为什么不在仓库里放样本：RAW 单文件二三十 MB，6 个就 130 MB+，克隆成本不可接受。
 * 测试用 `describe.skipIf(!existsSync(...))`，本机没拉就跳过；macOS 发布前跑：
 *   node scripts/fetch-raw-fixtures.mjs
 *   pnpm exec vitest run src/main/utils/__tests__/rawPreviewMatrix.test.ts
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'https://github.com/tellodaniel/revelraw-sample-raw-files/releases/download/v1'
const OUT = join(process.cwd(), 'e2e', 'fixtures', 'raw-matrix')
const FILES = [
  'Sony-a7III.ARW',
  'Canon-EOS-R.CR3',
  'Nikon-Z6.NEF',
  'Fujifilm-X-T4.RAF',
  'Ricoh-GR-III.DNG',
  'DJI-Mavic-3-Pro.DNG'
]

mkdirSync(OUT, { recursive: true })
const force = process.argv.includes('--force')
for (const name of FILES) {
  const dest = join(OUT, name)
  if (existsSync(dest) && !force) {
    console.log(`skip ${name}（已存在）`)
    continue
  }
  process.stdout.write(`download ${name} … `)
  const res = await fetch(`${BASE}/${name}`, { redirect: 'follow' })
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 1024 * 1024) throw new Error(`${name}: 文件过小 ${buf.length}`)
  writeFileSync(dest, buf)
  const sha = createHash('sha256').update(buf).digest('hex')
  console.log(`${(buf.length / 1024 / 1024).toFixed(1)} MB sha256=${sha.slice(0, 12)}…`)
}
console.log(`完成：${FILES.length} 个样本 → ${OUT}`)
if (existsSync(join(OUT, 'Sony-a7III.ARW'))) {
  console.log(`抽查首字节：${readFileSync(join(OUT, 'Sony-a7III.ARW')).subarray(0, 4).toString('hex')}`)
}
