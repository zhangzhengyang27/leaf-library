import type Database from 'better-sqlite3'
import type { Migration } from '.'

/**
 * 036: 日志落库表（I-13）。
 *
 * LogService 在 local/remote 模式下把 warn/error 写入 log_entries，并按 ts
 * 截断到 10000 行；但历史迁移链里一直没有这张表，启动后第一次写日志就会
 * 报 “no such table: log_entries”。补表 + ts 索引，保证落库与截断都能跑。
 *
 * 无 deleted_at：日志是只增的审计数据，清理由 LogService 按保留行数做。
 */
export const m036_log_entries: Migration = {
  version: 36,
  name: 'log_entries',
  up(db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS log_entries (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        ts        INTEGER NOT NULL,
        level     TEXT    NOT NULL,
        scope     TEXT    NOT NULL,
        msg       TEXT    NOT NULL,
        stack     TEXT,
        meta_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_log_entries_ts
        ON log_entries(ts);
    `)
  }
}
