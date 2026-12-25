import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir(), isReady: () => true }
}))

import { restoreDatabaseSnapshot } from '../database'

describe('I-17 迁移失败自动回滚', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('用快照覆盖主库并清掉失败迁移留下的 WAL', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-restore-'))
    dirs.push(dir)
    const db = join(dir, 'leaf.db')
    const snapshot = join(dir, 'leaf.db.pre-migration-v99.bak')
    writeFileSync(db, 'half-migrated')
    writeFileSync(`${db}-wal`, 'bad-wal')
    writeFileSync(`${db}-shm`, 'bad-shm')
    writeFileSync(snapshot, 'before-migration')
    writeFileSync(`${snapshot}-wal`, 'good-wal')

    restoreDatabaseSnapshot(db, snapshot)

    expect(readFileSync(db, 'utf8')).toBe('before-migration')
    expect(readFileSync(`${db}-wal`, 'utf8')).toBe('good-wal')
  })

  it('快照缺失时明确报错，不静默打开半升级库', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-restore-'))
    dirs.push(dir)
    expect(() => restoreDatabaseSnapshot(join(dir, 'leaf.db'), join(dir, 'missing.bak'))).toThrow(
      /快照不存在/
    )
  })
})
