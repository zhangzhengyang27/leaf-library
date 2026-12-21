/**
 * Vitest 全局前置：构建 workspace 插件开发包（frond-plugin-sdk → frond-raycast-api）。
 *
 * packages 下的单测直接测 dist 构建产物（与插件真实加载同源），而 dist 被
 * .gitignore 排除、pnpm install 也不构建；没有这一步，全新 clone 的
 * `pnpm test` 会因缺少各包的 dist 产物直接失败。每次跑测试前重建，同时
 * 杜绝「改了源码却测着旧字节码」。
 */
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export default function setup(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)))
  execFileSync(process.execPath, [resolve(root, 'scripts/build-plugin-packages.mjs')], {
    cwd: root,
    stdio: 'pipe'
  })
}
