#!/usr/bin/env node
/**
 * 构建仓库内插件开发包（frond-plugin-sdk → frond-raycast-api）。
 *
 * 两个包通过 pnpm workspace 链接，dist/ 被根 .gitignore 忽略：
 * - `pnpm typecheck` / `pnpm build` 会调用本脚本校验并产出 dist；
 * - `vitest.global-setup.ts` 在每次单测前调用本脚本，保证 packages 测试
 *   测到的永远是刚编译的产物，而不是过期的 dist。
 *
 * 直接调用根依赖里的 typescript/bin/tsc（Node 可执行文件 + JS 入口），
 * 避免 Windows 上 execFileSync('npm') 的 ENOENT 与 shell 注入面。
 */
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(root, 'package.json'))
const tscEntry = require.resolve('typescript/bin/tsc')

const PACKAGES = ['frond-plugin-sdk', 'frond-raycast-api']

for (const name of PACKAGES) {
  const cwd = resolve(root, 'packages', name)
  execFileSync(process.execPath, [tscEntry, '-p', 'tsconfig.json'], {
    cwd,
    stdio: 'inherit'
  })
}

console.log(`[build:packages] OK（${PACKAGES.join(' → ')}）`)
