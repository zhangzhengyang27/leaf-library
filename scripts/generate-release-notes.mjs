#!/usr/bin/env node
/**
 * K-10：从 git 提交生成 CHANGELOG 草稿。
 *
 * 用法：
 *   node scripts/generate-release-notes.mjs            # 输出到 stdout
 *   node scripts/generate-release-notes.mjs --write    # 插到 CHANGELOG 顶部
 *
 * 范围：上一个 v* tag 到 HEAD；没有 tag 时取最近 100 条。
 * 只做草稿：提交信息是开发者口径，发布前仍需按 Keep a Changelog 归类润色。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const write = process.argv.includes('--write')
const today = new Date().toISOString().slice(0, 10)

function git(args) {
  const bin = process.env.GIT_BIN || 'git'
  return execFileSync(bin, args, { encoding: 'utf8' }).trim()
}

let range = 'HEAD'
try {
  const last = git(['describe', '--tags', '--abbrev=0', '--match', 'v*'])
  if (last) range = `${last}..HEAD`
} catch {
  /* 没有 tag：取最近 100 条 */
}
const args = ['log', range, '--pretty=format:%s', '--no-merges']
if (range === 'HEAD') args.push('-100')
const lines = git(args)
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean)
  .filter((s) => !/^chore\(release\)/i.test(s))

const body = [
  `## ${today}`,
  '',
  '### 变更',
  '',
  ...lines.map((s) => `- ${s}`),
  ''
].join('\n')

if (!write) {
  process.stdout.write(body)
  process.exit(0)
}

const path = 'CHANGELOG.md'
const old = readFileSync(path, 'utf8')
const marker = '\n## '
const at = old.indexOf(marker)
const next = at >= 0 ? `${old.slice(0, at + 1)}${body}\n${old.slice(at + 1)}` : `${old}\n${body}`
writeFileSync(path, next)
console.log(`已写入 ${path}（${lines.length} 条提交）`)
