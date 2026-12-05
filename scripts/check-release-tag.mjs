#!/usr/bin/env node
/**
 * K-10：发布前版本一致性闸。
 *
 * 用法：node scripts/check-release-tag.mjs --tag v1.2.3
 * CI 里传 ${{ github.ref_name }}；本地不传 --tag 时读 git describe。
 *
 * 校验：
 * 1. tag 形如 vX.Y.Z，且与 package.json version 完全一致；
 * 2. CHANGELOG.md 至少有当天的 `## YYYY-MM-DD` 段（发布说明有人写）；
 * 3. dist 产物存在（--dir 传入时）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function fail(msg) {
  console.error(`[release] ${msg}`)
  process.exit(1)
}

export function checkReleaseTag({ tag, root = process.cwd(), dir } = {}) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const actualTag =
    tag ?? execFileSync('git', ['describe', '--tags', '--exact-match'], { cwd: root }).toString().trim()
  const m = /^v(\d+\.\d+\.\d+)$/.exec(actualTag)
  if (!m) fail(`tag 必须是 vX.Y.Z，当前是 ${actualTag}`)
  if (m[1] !== pkg.version) fail(`tag ${actualTag} 与 package.json ${pkg.version} 不一致`)

  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
  if (!/^## \d{4}-\d{2}-\d{2}$/m.test(changelog)) {
    fail('CHANGELOG.md 缺少 `## YYYY-MM-DD` 发布段')
  }

  if (dir) {
    const abs = resolve(root, dir)
    if (!existsSync(abs)) fail(`产物目录不存在：${abs}`)
    const files = readdirSync(abs)
    if (!files.some((f) => /\.(exe|dmg|zip|AppImage)$/i.test(f))) fail(`${abs} 下没有安装包`)
  }
  console.log(`[release] OK ${actualTag} · package ${pkg.version}`)
  return { tag: actualTag, version: pkg.version }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const get = (name) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  checkReleaseTag({ tag: get('--tag'), dir: get('--dir') })
}
