#!/usr/bin/env node
/**
 * J-01：核心覆盖率门。
 *
 * 全仓 58% 左右被 IPC/modules 的 Electron 装配代码拉低，不能直接当“核心”看。
 * 这里只统计真正承载风险的三块：
 *   src/main/db        数据、迁移、检索
 *   src/main/services  导入/备份/锁/MCP/AI/缩略图
 *   src/main/utils     路径、解码、文件安全
 *
 * 用法：先 `pnpm test:coverage` 生成 coverage/coverage-summary.json，再跑本脚本。
 * 阈值可用 CORE_COVERAGE_MIN 覆盖（默认 70）。
 */
import { readFileSync } from 'node:fs'

const SUMMARY = 'coverage/coverage-summary.json'
const MIN = Number(process.env.CORE_COVERAGE_MIN ?? 70)
const GROUPS = [
  ['db', /[\\/]src[\\/]main[\\/]db[\\/]/],
  ['services', /[\\/]src[\\/]main[\\/]services[\\/]/],
  ['utils', /[\\/]src[\\/]main[\\/]utils[\\/]/]
]

let summary
try {
  summary = JSON.parse(readFileSync(SUMMARY, 'utf-8'))
} catch (err) {
  console.error(`读不到 ${SUMMARY}，先跑 pnpm test:coverage：${err.message}`)
  process.exit(1)
}

const entries = Object.entries(summary).filter(([key]) => key !== 'total')
let totalLines = 0
let coveredLines = 0
const rows = []

for (const [name, pattern] of GROUPS) {
  const files = entries.filter(([key]) => pattern.test(key))
  let total = 0
  let covered = 0
  for (const [, value] of files) {
    total += value.lines.total
    covered += value.lines.covered
  }
  totalLines += total
  coveredLines += covered
  rows.push({
    name,
    files: files.length,
    total,
    covered,
    pct: total === 0 ? 0 : (covered / total) * 100
  })
}

const pct = totalLines === 0 ? 0 : (coveredLines / totalLines) * 100
for (const row of rows) {
  console.log(
    `${row.name.padEnd(9)} ${String(row.files).padStart(3)} files  ` +
      `${String(row.covered).padStart(5)}/${String(row.total).padEnd(5)} lines  ` +
      `${row.pct.toFixed(1)}%`
  )
}
console.log(`\n核心合计 ${coveredLines}/${totalLines} 行，${pct.toFixed(2)}%（门槛 ${MIN}%）`)

if (pct + 1e-9 < MIN) {
  console.error(`核心覆盖率低于门槛：${pct.toFixed(2)}% < ${MIN}%`)
  process.exit(1)
}
