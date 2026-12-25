#!/usr/bin/env node
/**
 * I-16：比较两次构建产物的 SHA256，确认可复现。
 *
 * 用法：
 *   node scripts/compare-builds.mjs out-a out-b
 *
 * 只比较文件内容与相对路径；目录时间戳不参与。任一侧缺文件、多文件或哈希不一致
 * 都会以非 0 退出，并列出差异。CI 可在两次独立构建后运行本脚本。
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const [left, right] = process.argv.slice(2)
if (!left || !right) {
  console.error('用法：node scripts/compare-builds.mjs <buildA> <buildB>')
  process.exit(2)
}

function walk(root) {
  const out = []
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      const st = statSync(full)
      if (st.isDirectory()) visit(full)
      else out.push(full)
    }
  }
  visit(root)
  return out
}

function manifest(root) {
  const map = new Map()
  for (const file of walk(root)) {
    const rel = relative(root, file).replaceAll('\\', '/')
    map.set(rel, createHash('sha256').update(readFileSync(file)).digest('hex'))
  }
  return map
}

const a = manifest(left)
const b = manifest(right)
const onlyA = [...a.keys()].filter((k) => !b.has(k))
const onlyB = [...b.keys()].filter((k) => !a.has(k))
const changed = [...a.keys()].filter((k) => b.has(k) && a.get(k) !== b.get(k))

if (onlyA.length || onlyB.length || changed.length) {
  if (onlyA.length) console.error(`仅 A 有：\n  ${onlyA.join('\n  ')}`)
  if (onlyB.length) console.error(`仅 B 有：\n  ${onlyB.join('\n  ')}`)
  if (changed.length) console.error(`内容不同：\n  ${changed.join('\n  ')}`)
  process.exit(1)
}
console.log(`可复现：${a.size} 个文件哈希一致`)
