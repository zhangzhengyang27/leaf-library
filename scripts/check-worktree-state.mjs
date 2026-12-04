#!/usr/bin/env node
/**
 * J-13：写盘前对账。只读，不改工作区。
 *
 * 背景：2026-09 两次事故都是「另一个会话在飞改动被顺手覆盖/回滚」。
 * 这个脚本把 AGENTS.md §1 的对账动作变成一条命令：
 *   node scripts/check-worktree-state.mjs
 * 默认永远 exit 0（给人看）；CI 用 --strict：工作区有已跟踪改动才失败
 * （CI 是干净 checkout，出现改动说明构建/测试偷偷写了源码）。
 */
import { execFileSync } from 'node:child_process'

const strict = process.argv.includes('--strict')

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

let branch = '(detached)'
let head = '(unknown)'
let changes = ''
try {
  branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  head = git(['log', '-1', '--oneline'])
  changes = git(['status', '--porcelain=v1'])
} catch (error) {
  console.error(`[worktree] 不是可用的 git 工作区：${error.message}`)
  process.exit(strict ? 1 : 0)
}

const lines = changes ? changes.split('\n').filter(Boolean) : []
const tracked = lines.filter((l) => !l.startsWith('??'))
const untracked = lines.filter((l) => l.startsWith('??'))

console.log(`[worktree] 分支：${branch}`)
console.log(`[worktree] HEAD：${head}`)
console.log(`[worktree] 已跟踪改动：${tracked.length}，未跟踪文件：${untracked.length}`)

if (tracked.length) {
  console.log('\n已跟踪改动（写盘前先确认是不是你自己的在飞工作）：')
  for (const line of tracked) console.log(`  ${line}`)
}
if (untracked.length) {
  console.log('\n未跟踪文件（提交前确认是否该进仓库）：')
  for (const line of untracked) console.log(`  ${line}`)
}
if (!lines.length) {
  console.log('[worktree] 工作区干净。')
} else {
  console.log(
    '\n提醒：同一时刻只允许一个会话写工作区；不认识的在飞改动先问，不要顺手修、不要回滚。'
  )
}

if (strict && tracked.length) {
  console.error('[worktree] --strict：检测到已跟踪改动，失败。')
  process.exit(1)
}
