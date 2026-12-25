// ⚠ 2026-09-22 桌面删除事故后重建的配置，非原件。原件从未进入任何快照/会话记录。
// 依据：同作者姊妹仓 electron-tools 的 vitest.config.ts 全文（已恢复）+ 本仓 src 下 10 个 __tests__ 目录
import { resolve } from 'path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  resolve: {
    alias: {
      '@main': resolve(__dirname, 'src/main'),
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@components': resolve(__dirname, 'src/renderer/src/components'),
      '@composables': resolve(__dirname, 'src/renderer/src/composables'),
      '@utils': resolve(__dirname, 'src/renderer/src/utils'),
      '@views': resolve(__dirname, 'src/renderer/src/views')
    }
  },
  plugins: [vue()],
  test: {
    // 构建 workspace 插件包（packages/frond-plugin-sdk → frond-raycast-api）的 dist
    globalSetup: ['./vitest.global-setup.ts'],
    // 原生模块（better-sqlite3 / onnxruntime-node）在 worker_threads 收尾时会以
    // 「recursive_mutex lock failed」崩掉进程——测试全绿但退出码非零（2026-09-25 复现，
    // HEAD 既有问题，CI 转正后会误红）。pool 换 forks 后退出码干净，耗时基本不变。
    pool: 'forks',
    // 只认 src 与 workspace packages 下的单测；恢复暂存池（_recovered-usable / _compiled-from-cache / _错位-src根 /
    // build-snapshot-*）里也有 *.test.ts，它们不是源码，默认 glob 会把它们当测试收进来
    include: ['src/**/*.{test,spec}.{ts,mts,mjs}', 'packages/**/__tests__/*.test.{ts,mts,mjs}'],
    exclude: [
      'e2e/**',
      'scripts/**',
      '**/node_modules/**',
      'references/**',
      '_recovered-usable/**',
      '_compiled-from-cache/**',
      '_错位-src根/**',
      'build-snapshot-*/**'
    ],
    // 2026-09-25 治理：先只出报告不设阈值，让「db/repos 只测了 1 个、services 约 40% 零覆盖」
    // 这类盲区变成可见数字（baseline 见 docs/BACKLOG.md）
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
      include: ['src/**'],
      exclude: [
        'src/**/__tests__/**',
        'src/**/*.d.ts',
        'src/**/*.bundle.ts',
        'src/renderer/src/env.d.ts'
      ],
      // J-02：2026-12 基线（lines 59.34 / branches 73.93 / functions 51.53）。
      // 阈值取整并略低于基线，先保证「不下降」；shared 是跨进程契约，单独抬高。
      thresholds: {
        lines: 59,
        branches: 73,
        functions: 51,
        statements: 59,
        'src/shared/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90
        }
      }
    }
  }
})
