import Database from 'better-sqlite3'
import { appMigrations } from '../../../db/app-migrations'

/** 测试用内存应用域数据库：执行全部应用域迁移 */
export function createTestAppDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = MEMORY')
  db.pragma('foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS app_meta (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)
  for (const migration of appMigrations) {
    const tx = db.transaction(() => {
      migration.up(db)
      db.prepare('INSERT INTO app_meta (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        Date.now()
      )
    })
    tx()
  }
  return db
}
