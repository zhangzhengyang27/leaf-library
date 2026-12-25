/**
 * J-14：变异测试配置守卫。
 *
 * Stryker 本身不常驻 CI（每周一次），但配置被误删/改窄时没人会发现。
 * 这里只断言“关键路径仍在 mutate 列表里、门槛没有倒退”，不跑变异。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const config = JSON.parse(readFileSync(resolve(process.cwd(), 'stryker.config.json'), 'utf8')) as {
  mutate: string[]
  testRunner: string
  thresholds: { break: number; low: number; high: number }
}

describe('J-14 变异测试配置', () => {
  it('覆盖导入/删除/备份/搜索/锁五条关键路径', () => {
    const joined = config.mutate.join('\n')
    for (const target of [
      'ImportFolderTree.ts', // 导入
      'FolderLockService.ts', // 文件夹删除/锁
      'PhotosLockService.ts', // 相册锁
      'backup.ts', // 备份
      'BackupIntegrity.ts', // 备份完整性
      'searchBigram.ts' // 搜索
    ]) {
      expect(joined).toContain(target)
    }
    expect(config.testRunner).toBe('vitest')
  })

  it('门槛不低于基线（2026-12 实测 70.23）', () => {
    expect(config.thresholds.break).toBeGreaterThanOrEqual(65)
    expect(config.thresholds.low).toBeGreaterThanOrEqual(config.thresholds.break)
  })
})
