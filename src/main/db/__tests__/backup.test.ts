/**
 * 启动备份：按库分目录 / 每天最多一次 / 每库保留 N 份。
 */
import { afterAll, describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backupDatabase, backupDirFor } from '../backup'

const root = mkdtempSync(join(tmpdir(), 'leaf-backup-test-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function makeDb(name: string, bytes = 100): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const p = join(dir, 'library.db')
  writeFileSync(p, 'x'.repeat(bytes))
  return p
}

const at = (day: number, hour = 10): (() => Date) => {
  return () => new Date(2026, 11, day, hour, 0, 0)
}

describe('backupDatabase', () => {
  it('库文件不存在 / 小于阈值时不备份', () => {
    const missing = join(root, 'none', 'library.db')
    expect(backupDatabase({ dbPath: missing, userDataDir: root }).reason).toBe('missing')

    const small = makeDb('small', 5)
    expect(backupDatabase({ dbPath: small, userDataDir: root, thresholdBytes: 10 }).reason).toBe(
      'below-threshold'
    )
  })

  it('按库分目录、文件名带库名与日期，主库与 -wal 一起复制', () => {
    const db = makeDb('lib-a')
    writeFileSync(`${db}-wal`, 'wal')
    const r = backupDatabase({
      dbPath: db,
      userDataDir: root,
      thresholdBytes: 10,
      deps: { now: at(1) }
    })
    expect(r.created).toBe(true)
    expect(r.path).toBe(join(backupDirFor(root, db), 'library.db.20261201-100000.bak'))
    expect(readFileSync(r.path!, 'utf8')).toBe('x'.repeat(100))
    expect(existsSync(`${r.path}-wal`)).toBe(true)
  })

  it('同一天再次启动跳过；跨天再备份', () => {
    const db = makeDb('lib-b')
    const base = { dbPath: db, userDataDir: root, thresholdBytes: 10 }
    expect(backupDatabase({ ...base, deps: { now: at(2, 9) } }).created).toBe(true)
    expect(backupDatabase({ ...base, deps: { now: at(2, 18) } }).reason).toBe(
      'already-backed-up-today'
    )
    expect(backupDatabase({ ...base, deps: { now: at(3, 9) } }).created).toBe(true)

    const files = readdirSync(backupDirFor(root, db)).filter((f) => f.endsWith('.bak'))
    expect(files.sort()).toEqual([
      'library.db.20261202-090000.bak',
      'library.db.20261203-090000.bak'
    ])
  })

  it('每库只保留 3 份，旧的连 -wal 一起清掉', () => {
    const db = makeDb('lib-c')
    for (const day of [4, 5, 6, 7]) {
      backupDatabase({
        dbPath: db,
        userDataDir: root,
        thresholdBytes: 10,
        keep: 3,
        deps: { now: at(day) }
      })
    }
    const dir = backupDirFor(root, db)
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.bak'))
      .sort()
    expect(files).toEqual([
      'library.db.20261205-100000.bak',
      'library.db.20261206-100000.bak',
      'library.db.20261207-100000.bak'
    ])
  })

  it('force+label 忽略阈值与当天去重，生成迁移前快照', () => {
    const db = makeDb('lib-pre', 5)
    const base = { dbPath: db, userDataDir: root, thresholdBytes: 10 }
    expect(backupDatabase({ ...base, deps: { now: at(13) } }).reason).toBe('below-threshold')
    const first = backupDatabase({
      ...base,
      force: true,
      label: 'pre-migration-v30',
      deps: { now: at(13) }
    })
    expect(first.created).toBe(true)
    expect(first.path).toBe(
      join(backupDirFor(root, db), 'library.db.pre-migration-v30.20261213-100000.bak')
    )
    const second = backupDatabase({
      ...base,
      force: true,
      label: 'pre-migration-v31',
      deps: { now: at(13, 11) }
    })
    expect(second.created).toBe(true)
  })

  it('两个库各用各的目录与保留额度，互不清理', () => {
    const a = makeDb('lib-x')
    const b = makeDb('lib-y')
    for (const day of [8, 9, 10, 11]) {
      backupDatabase({
        dbPath: a,
        userDataDir: root,
        thresholdBytes: 10,
        keep: 3,
        deps: { now: at(day) }
      })
    }
    backupDatabase({
      dbPath: b,
      userDataDir: root,
      thresholdBytes: 10,
      deps: { now: at(12) }
    })

    expect(backupDirFor(root, a)).not.toBe(backupDirFor(root, b))
    const aFiles = readdirSync(backupDirFor(root, a)).filter((f) => f.endsWith('.bak'))
    const bFiles = readdirSync(backupDirFor(root, b)).filter((f) => f.endsWith('.bak'))
    expect(aFiles).toHaveLength(3)
    expect(bFiles).toHaveLength(1)
  })
})
