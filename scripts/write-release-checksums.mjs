#!/usr/bin/env node
/**
 * 为发布产物生成 SHA256SUMS（K-02）。
 *
 * 只收安装包一类文件，不收 blockmap / builder-*.yml / latest*.yml：
 * 校验和是给用户核对下载文件的，不是给更新器做差分用的。
 *
 * 用法：
 *   node scripts/write-release-checksums.mjs --dir dist --out dist/SHA256SUMS-win-x64.txt
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const dir = arg('--dir', 'dist')
const out = arg('--out', join(dir, 'SHA256SUMS.txt'))
const ARTIFACT_RE = /\.(exe|msi|dmg|pkg|zip|AppImage|snap|deb|rpm|tar\.gz)$/i

let entries
try {
  entries = readdirSync(dir)
} catch (err) {
  console.error(`[checksums] 读不到产物目录 ${dir}: ${err.message}`)
  process.exit(1)
}

const files = entries
  .filter((name) => ARTIFACT_RE.test(name))
  .filter((name) => {
    try {
      return statSync(join(dir, name)).isFile()
    } catch {
      return false
    }
  })
  .sort()

if (!files.length) {
  console.error(`[checksums] ${dir} 下没有可校验的安装包（先跑 electron-builder）`)
  process.exit(1)
}

const lines = files.map((name) => {
  const hash = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')
  return `${hash}  ${basename(name)}`
})
writeFileSync(out, `${lines.join('\n')}\n`, 'utf8')
console.log(`[checksums] ${files.length} 个产物 → ${out}`)
for (const line of lines) console.log(`  ${line}`)
