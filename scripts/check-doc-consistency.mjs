#!/usr/bin/env node
/**
 * J-10：文档与代码一致性闸。
 *
 * 只钉“已经漂移过、且能机器判定”的几处，避免做成全文 lint：
 *  1. Electron 已升到 44+ 时，BACKLOG 不得还挂着「Electron 38 → 44 升级」未完成；
 *  2. 动作宏源码已存在时，BACKLOG 不得还挂着「Actions 宏」未完成；
 *  3. 运行时注册 leaf:// 时，electron-builder.yml 必须有 protocols.schemes 含 leaf；
 *  4. K-01/K-02 的发布脚本与说明必须存在，且 release.yml 真的调用了它们；
 *  5. DB_SCHEMA.md 头部「migration 累计到 `NNN_name`」与 §8.4 迁移历史区间对齐最新 migration 文件
 *     （审查 2026-12-17：此前文档停在 v19/032，实际已到 036）。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const fail = []
function read(rel) {
  return readFileSync(resolve(root, rel), 'utf8')
}
function need(rel) {
  if (!existsSync(resolve(root, rel))) fail.push(`缺少文件：${rel}`)
  return existsSync(resolve(root, rel)) ? read(rel) : ''
}

const pkg = JSON.parse(read('package.json'))
const electronMajor = Number(String(pkg.devDependencies?.electron ?? '').replace(/^[^\d]*/, '').split('.')[0])
const backlog = need('docs/BACKLOG.md')

if (electronMajor >= 44 && /^- \[ \] \*\*Electron 38 → 44 升级\*\*/m.test(backlog)) {
  fail.push(`package.json 已是 Electron ${electronMajor}，BACKLOG 仍挂着未完成的「Electron 38 → 44 升级」`)
}

if (
  existsSync(resolve(root, 'src/renderer/src/composables/useAssetMacros.ts')) &&
  /^- \[ \] \*\*Actions 宏\*\*/m.test(backlog)
) {
  fail.push('动作宏源码已存在，BACKLOG 仍挂着未完成的「Actions 宏」')
}

const builder = need('electron-builder.yml')
const deepLink = need('src/main/modules/deepLink.ts')
if (deepLink.includes('setAsDefaultProtocolClient') && !/^\s*protocols:\s*$/m.test(builder)) {
  fail.push('运行时注册 leaf://，但 electron-builder.yml 没有 protocols 段（安装器不会注册 scheme）')
}
if (/^\s*protocols:\s*$/m.test(builder) && !/^\s*-\s*leaf\s*$/m.test(builder)) {
  fail.push('electron-builder.yml 的 protocols 未声明 leaf scheme')
}
const nsisInclude = need('build/installer.nsh')
if (!builder.includes('include: build/installer.nsh')) {
  fail.push('electron-builder.yml 没有把 build/installer.nsh 接进 NSIS（Windows leaf:// 不会写入注册表）')
}
for (const token of ['customInstall', 'customUnInstall', 'Software\\Classes\\leaf']) {
  if (!nsisInclude.includes(token)) fail.push(`build/installer.nsh 缺少 ${token}`)
}

need('scripts/write-release-checksums.mjs')
need('docs/RELEASE_SIGNING.md')
const release = need('.github/workflows/release.yml')
for (const token of ['write-release-checksums.mjs', 'SHA256SUMS-', 'UNSIGNED-BUILD-']) {
  if (!release.includes(token)) fail.push(`release.yml 缺少发布完整性步骤：${token}`)
}

// 5. DB_SCHEMA.md 版本头 / §8.4 区间 与最新 migration 文件对齐
const schemaDoc = need('docs/DB_SCHEMA.md')
const migDir = resolve(root, 'src/main/db/migrations')
const latestMig = existsSync(migDir)
  ? readdirSync(migDir)
      .filter((f) => /^\d{3}_.+\.ts$/.test(f))
      .sort()
      .pop()
  : null
if (latestMig) {
  const latest = latestMig.replace(/\.ts$/, '')
  const latestVer = latest.slice(0, 3)
  const headMatch = schemaDoc.match(/migration 累计到 `(\d{3}_[a-z0-9_]+)`/)
  if (!headMatch) fail.push('DB_SCHEMA.md 头部缺少「migration 累计到 `NNN_name`」')
  else if (headMatch[1] !== latest) {
    fail.push(`DB_SCHEMA.md 头部写着 migration ${headMatch[1]}，实际最新是 ${latest}`)
  }
  const histMatch = schemaDoc.match(/### 8\.4 迁移历史（独立版 001 → (\d{3})）/)
  if (!histMatch) fail.push('DB_SCHEMA.md 缺少 §8.4 迁移历史标题')
  else if (histMatch[1] !== latestVer) {
    fail.push(`DB_SCHEMA.md §8.4 迁移历史写到 ${histMatch[1]}，实际最新是 ${latestVer}`)
  }
}

if (fail.length) {
  console.error('[check-doc-consistency] FAIL')
  for (const f of fail) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(
  `[check-doc-consistency] OK（Electron ${electronMajor}，BACKLOG 无已知过期项，leaf:// 与发布校验和已接线）`
)
