/**
 * 图标清单：扫描源码里的 AppIcon 引用，对照 Eagle 资产与 Lucide 替代，列出缺口。
 *
 * 用法：node scripts/icon-inventory.mjs
 * 退出码 1 表示有引用解析不到（CI 的 check-source-integrity 也会挡，这里用于开发时定位）。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const ICON_ROOTS = [
  join(ROOT, 'src/renderer/src/assets/eagle-icons'),
  join(ROOT, 'src/renderer/src/assets/lucide-icons')
]

const available = new Set()
for (const dir of ICON_ROOTS) {
  if (!existsSync(dir)) continue
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(svg|png)$/.test(e.name)) {
        const rel = relative(dir, p)
          .replace(/\\/g, '/')
          .replace(/\.(svg|png)$/, '')
          .replace(/^(icons|masks)\//, '')
        available.add(rel)
        available.add(basename(rel))
      }
    }
  }
  walk(dir)
}

const refs = new Set()
for (const root of ['src/renderer', 'src/shared', 'src/main', 'src/preload']) {
  const walk = (d) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      const rel = join(d, e.name)
      if (e.isDirectory()) walk(rel)
      else if (
        /\.(vue|ts)$/.test(e.name) &&
        !rel.includes('__tests__') &&
        !/\.(test|spec)\./.test(rel)
      ) {
        const text = readFileSync(join(ROOT, rel), 'utf8')
        for (const m of text.matchAll(/icon(?:=|"|\s*:\s*)['"]([a-zA-Z0-9/_-]+)['"]/g))
          refs.add(m[1])
      }
    }
  }
  walk(root)
}

const dynamic = new Set(['LAYOUT_TOOLBAR_ICON', 'icon'])
const missing = [...refs].filter((n) => !available.has(n) && !dynamic.has(n)).sort()
console.log(`引用 ${refs.size} 个图标名，可用资产 ${available.size} 个键`)
if (missing.length) {
  console.error(`缺失 ${missing.length} 个：`)
  for (const n of missing) console.error('  ' + n)
  process.exit(1)
}
console.log('全部引用都能解析。')
