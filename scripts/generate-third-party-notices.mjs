#!/usr/bin/env node
/**
 * L-06：生成生产依赖许可证清单。
 *
 * 数据源是 pnpm 自己的锁文件解析（pnpm licenses list --prod --json），
 * 不猜 node_modules。生成物只列包名/版本/许可，不复制每个许可证全文
 * （全文在各依赖包内随包分发；发布包如需全文，用 electron-builder 的
 * license 收集或单独打包 licenses/）。
 *
 * 用法：
 *   pnpm licenses            # 写入 docs/第三方依赖许可证.md
 *   pnpm licenses --check    # 只校验文件是否最新（CI 可用）
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve('docs/第三方依赖许可证.md')
const CHECK = process.argv.includes('--check')

function collect() {
  const raw = execSync('pnpm licenses list --prod --json', {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  })
  const parsed = JSON.parse(raw)
  const rows = []
  for (const [license, packages] of Object.entries(parsed)) {
    for (const pkg of packages) {
      const versions = Array.isArray(pkg.versions) ? pkg.versions : []
      rows.push({
        name: pkg.name,
        version: versions.join(', ') || '—',
        license: license || 'UNKNOWN'
      })
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  return rows
}

function render(rows) {
  const counts = new Map()
  for (const r of rows) counts.set(r.license, (counts.get(r.license) ?? 0) + 1)
  const summary = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([license, count]) => `| ${license} | ${count} |`)
    .join('\n')

  return `# 第三方依赖许可证清单

> 由 \`pnpm licenses\` 生成，请勿手改。更新依赖后运行 \`pnpm licenses\`。
> 生成日期：${new Date().toISOString().slice(0, 10)}；生产依赖 ${rows.length} 个。

## 许可分布

| 许可证 | 包数 |
| --- | --- |
${summary}

## 依赖明细

| 包 | 版本 | 许可证 |
| --- | --- | --- |
${rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} |`).join('\n')}

## 说明

- 本清单只覆盖 \`dependencies\` 的生产依赖；开发依赖见 \`pnpm-lock.yaml\`。
- 各依赖的许可证全文随包分发，位于对应包的 \`LICENSE\` 文件。
- 图标资产（Lucide/Feather）单独声明见根目录 \`THIRD_PARTY_NOTICES.md\`。
- 如发布包需要完整许可证全文，请在打包流程中收集 \`node_modules/*/LICENSE\` 并随安装包附带。
`
}

const content = render(collect())
if (CHECK) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  // 日期每天变，校验时忽略生成日期行
  const strip = (s) => s.replace(/^> 生成日期：.*$/m, '')
  if (strip(current) !== strip(content)) {
    console.error('[licenses] docs/第三方依赖许可证.md 不是最新，请运行 pnpm licenses')
    process.exit(1)
  }
  console.log('[licenses] OK，许可证清单为最新。')
} else {
  writeFileSync(OUT, content, 'utf8')
  console.log(`[licenses] 已写入 ${OUT}（${collect().length} 个生产依赖）`)
}
