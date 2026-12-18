#!/usr/bin/env node
/**
 * J-15：依赖大版本基线检查。
 *
 * 只做“不得低于已评审基线”的硬检查，不联网、不判断最新版；
 * 需要升级时先改 docs/依赖升级策略.md 的矩阵，再改这里的 BASELINE。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))
const all = { ...pkg.dependencies, ...pkg.devDependencies }

const BASELINE = {
  electron: 44,
  vite: 7,
  'electron-vite': 4,
  vue: 3,
  'vue-router': 4,
  pinia: 2,
  tailwindcss: 3,
  'better-sqlite3': 13,
  'naive-ui': 2
}

function major(range) {
  if (typeof range !== 'string') return NaN
  const m = range.match(/(\d+)(?:\.\d+){0,2}/)
  return m ? Number(m[1]) : NaN
}

let failed = false
const rows = []

for (const [name, minMajor] of Object.entries(BASELINE)) {
  const range = all[name]
  if (!range) {
    rows.push({ name, range: '缺失', minMajor, ok: false })
    failed = true
    continue
  }
  if (range === 'latest' || range === '*' || range.startsWith('workspace:')) {
    rows.push({ name, range, minMajor, ok: false })
    failed = true
    continue
  }
  const actual = major(range)
  const ok = Number.isFinite(actual) && actual >= minMajor
  rows.push({ name, range, minMajor, actual, ok })
  if (!ok) failed = true
}

const width = Math.max(...rows.map((r) => r.name.length), 4)
console.log('J-15 依赖大版本基线')
for (const r of rows) {
  const status = r.ok ? 'OK ' : 'FAIL'
  console.log(
    `  ${status} ${r.name.padEnd(width)} ${String(r.range).padEnd(12)} 基线 >= ${r.minMajor}`
  )
}

if (failed) {
  console.error('\n存在低于基线或不可判定的依赖；先评估升级，或在 docs/依赖升级策略.md 记录例外。')
  process.exit(1)
}
