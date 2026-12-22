import type { AppMigration } from './index'

/**
 * 002 · 本地日历事件表（Leaf × Frond ④a）
 *
 * - 本地日历 Provider 为三平台通用兜底；macOS 另有 EventKit 只读/写入适配
 * - 会议链接不落库：读取时由 url/location/notes 统一提取，避免冗余不一致
 */
const SQL = `
CREATE TABLE IF NOT EXISTS frond_calendar_events (
  id         TEXT    PRIMARY KEY,
  title      TEXT    NOT NULL,
  start_ms   INTEGER NOT NULL,
  end_ms     INTEGER NOT NULL,
  is_all_day INTEGER NOT NULL DEFAULT 0,
  location   TEXT    NOT NULL DEFAULT '',
  notes      TEXT    NOT NULL DEFAULT '',
  url        TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_calendar_events_span
  ON frond_calendar_events(start_ms, end_ms);
`

export const m002_frondCalendar: AppMigration = {
  version: 2,
  name: 'frond_calendar_events',
  up(db) {
    db.exec(SQL)
  }
}
