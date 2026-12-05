import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { m036_log_entries } from '../migrations/036_log_entries'

describe('迁移 036 · log_entries', () => {
  let db: Database.Database | null = null
  afterEach(() => {
    db?.close()
    db = null
  })

  it('建表后 LogService 的 INSERT 不再报 no such table', () => {
    db = new Database(':memory:')
    m036_log_entries.up(db)
    const table = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='log_entries'")
      .get() as { name: string } | undefined
    expect(table?.name).toBe('log_entries')

    db.prepare(
      'INSERT INTO log_entries (ts, level, scope, msg, stack, meta_json) VALUES (?, ?, ?, ?, ?, NULL)'
    ).run(Date.now(), 'warn', 'main', 'probe', null)
    const row = db.prepare('SELECT level, scope, msg FROM log_entries').get() as {
      level: string
      scope: string
      msg: string
    }
    expect(row).toEqual({ level: 'warn', scope: 'main', msg: 'probe' })
  })

  it('重复执行是幂等的', () => {
    db = new Database(':memory:')
    m036_log_entries.up(db)
    expect(() => m036_log_entries.up(db)).not.toThrow()
  })
})
