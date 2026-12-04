/**
 * 把 app-icon-map.mjs 里映射到的 Lucide SVG 复制成应用图标。
 *
 * 用法：node scripts/generate-app-icons.mjs
 * 产物：src/renderer/src/assets/lucide-icons/**（入库，AppIcon 通过 import.meta.glob 加载）
 *
 * 只复制、不改色：Lucide 的 stroke=currentColor 配合 AppIcon 的 CSS mask 渲染，
 * 颜色仍由调用方的 text-* / color 控制。多色图标不要走这里。
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_ICON_MAP } from './app-icon-map.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const SRC = join(ROOT, 'node_modules/lucide-static/icons')
const DEST = join(ROOT, 'src/renderer/src/assets/lucide-icons')

let written = 0
const missing = []
for (const [name, lucide] of Object.entries(APP_ICON_MAP)) {
  const from = join(SRC, `${lucide}.svg`)
  const to = join(DEST, `${name}.svg`)
  try {
    const svg = readFileSync(from, 'utf8')
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
    // 双保险：Lucide 的图标必须是 currentColor，否则 mask 下会是固定黑色
    if (!svg.includes('currentColor')) {
      writeFileSync(to, svg.replace(/stroke="[^"]*"/g, 'stroke="currentColor"'))
    }
    written++
  } catch {
    missing.push(`${name} → ${lucide}`)
  }
}

if (missing.length) {
  console.error(`生成失败 ${missing.length} 个：\n${missing.join('\n')}`)
  process.exit(1)
}
console.log(`已生成 ${written} 个 Lucide 图标 → ${DEST}`)
