import type { AppMigration } from './index'

/**
 * 应用域基线：Frond 在用表的最终形态（合并 Frond 001–036 中仍生效的结构）。
 *
 * 与 Frond 原表的差异：
 * - 统一 frond_ 前缀（tag_tags / folder_folders / snip_* / pom_* / notes / reminders 等）
 * - 全局偏好表为 app_pref_preferences（key 使用 frond.* / app.* 命名空间）
 * - 不创建已废弃的 rec_* / ss_screenshots / photo_* / wall_* / lib_files / music_* / om_*
 * - 不创建已删除的 snip_snippets_fts；搜索走 search_text 明文列
 */
const BASELINE_SQL = `
CREATE TABLE IF NOT EXISTS app_pref_preferences (
  key        TEXT PRIMARY KEY,
  value      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ─────────── 标签（片段/启动器标签，与 Leaf 素材标签隔离） ───────────
CREATE TABLE IF NOT EXISTS frond_tag_tags (
  id          TEXT PRIMARY KEY,
  name        TEXT    NOT NULL,
  color       TEXT,
  icon        TEXT,
  parent_id   TEXT,
  description TEXT,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_frond_tag_tags_name   ON frond_tag_tags(name);
CREATE INDEX IF NOT EXISTS idx_frond_tag_tags_parent ON frond_tag_tags(parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_frond_tag_tags_unique_name_active
  ON frond_tag_tags(name) WHERE deleted_at IS NULL;

-- ─────────── 片段文件夹 ───────────
CREATE TABLE IF NOT EXISTS frond_folder_folders (
  id               TEXT PRIMARY KEY,
  name             TEXT    NOT NULL,
  path             TEXT,
  parent_id        TEXT,
  icon             TEXT,
  is_pinned        INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  last_scan_at     INTEGER,
  default_language TEXT    NOT NULL DEFAULT 'plaintext',
  is_open          INTEGER NOT NULL DEFAULT 0,
  order_index      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_frond_folder_folders_parent ON frond_folder_folders(parent_id, order_index);
CREATE INDEX IF NOT EXISTS idx_frond_folder_folders_path   ON frond_folder_folders(path);

-- ─────────── 代码片段 ───────────
CREATE TABLE IF NOT EXISTS frond_snip_folders (
  id         TEXT PRIMARY KEY,
  name       TEXT    NOT NULL,
  parent_id  TEXT,
  icon       TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_snip_folders_parent ON frond_snip_folders(parent_id, sort_order);

CREATE TABLE IF NOT EXISTS frond_snip_snippets (
  id          TEXT PRIMARY KEY,
  folder_id   TEXT,
  title       TEXT    NOT NULL,
  content     TEXT    NOT NULL DEFAULT '',
  language    TEXT    NOT NULL DEFAULT 'plaintext',
  description TEXT,
  trigger     TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER,
  search_text TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_frond_snip_snippets_folder   ON frond_snip_snippets(folder_id);
CREATE INDEX IF NOT EXISTS idx_frond_snip_snippets_favorite ON frond_snip_snippets(is_favorite);
CREATE INDEX IF NOT EXISTS idx_frond_snip_snippets_updated  ON frond_snip_snippets(updated_at DESC);

CREATE TABLE IF NOT EXISTS frond_snip_snippet_contents (
  id           TEXT PRIMARY KEY,
  snippet_id   TEXT    NOT NULL,
  label        TEXT    NOT NULL,
  value        TEXT    NOT NULL,
  language     TEXT    NOT NULL DEFAULT 'plaintext',
  position     INTEGER NOT NULL DEFAULT 0,
  content_type TEXT    NOT NULL DEFAULT 'text',
  FOREIGN KEY (snippet_id) REFERENCES frond_snip_snippets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_frond_snip_snippet_contents_snippet
  ON frond_snip_snippet_contents(snippet_id, position);

CREATE TABLE IF NOT EXISTS frond_snip_tags (
  snippet_id TEXT    NOT NULL,
  tag_id     TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (snippet_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_frond_snip_tags_tag ON frond_snip_tags(tag_id);

-- ─────────── 番茄钟 ───────────
CREATE TABLE IF NOT EXISTS frond_pom_projects (
  id         TEXT PRIMARY KEY,
  name       TEXT    NOT NULL,
  color      TEXT    NOT NULL DEFAULT '#4a90e2',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_frond_pom_projects_sort
  ON frond_pom_projects(sort_order) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS frond_pom_tasks (
  id           TEXT PRIMARY KEY,
  title        TEXT    NOT NULL,
  description  TEXT,
  estimate_ms  INTEGER,
  actual_ms    INTEGER NOT NULL DEFAULT 0,
  status       TEXT    NOT NULL DEFAULT 'pending',
  priority     INTEGER NOT NULL DEFAULT 0,
  due_at       INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  completed_at INTEGER,
  deleted_at   INTEGER,
  project_id   TEXT
);
CREATE INDEX IF NOT EXISTS idx_frond_pom_tasks_status   ON frond_pom_tasks(status);
CREATE INDEX IF NOT EXISTS idx_frond_pom_tasks_priority ON frond_pom_tasks(priority DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_frond_pom_tasks_due      ON frond_pom_tasks(due_at);
CREATE INDEX IF NOT EXISTS idx_frond_pom_tasks_project
  ON frond_pom_tasks(project_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS frond_pom_pomodoros (
  id          TEXT PRIMARY KEY,
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  state       TEXT    NOT NULL DEFAULT 'completed',
  task_id     TEXT,
  task_title  TEXT,
  note        TEXT,
  project_id  TEXT
);
CREATE INDEX IF NOT EXISTS idx_frond_pom_pomodoros_started_desc ON frond_pom_pomodoros(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_frond_pom_pomodoros_project
  ON frond_pom_pomodoros(project_id) WHERE project_id IS NOT NULL;

-- ─────────── 笔记 ───────────
CREATE TABLE IF NOT EXISTS frond_note_folders (
  id         TEXT PRIMARY KEY,
  name       TEXT    NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS frond_notes (
  id         TEXT PRIMARY KEY,
  title      TEXT    NOT NULL DEFAULT '',
  content    TEXT    NOT NULL DEFAULT '',
  folder_id  TEXT,
  is_pinned  INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_notes_folder  ON frond_notes(folder_id);
CREATE INDEX IF NOT EXISTS idx_frond_notes_deleted ON frond_notes(is_deleted);
CREATE INDEX IF NOT EXISTS idx_frond_notes_pinned  ON frond_notes(is_pinned);
CREATE INDEX IF NOT EXISTS idx_frond_notes_updated ON frond_notes(updated_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS frond_notes_fts USING fts5(
  title, content, content='frond_notes', content_rowid='rowid'
);
CREATE TRIGGER IF NOT EXISTS frond_notes_ai AFTER INSERT ON frond_notes BEGIN
  INSERT INTO frond_notes_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content);
END;
CREATE TRIGGER IF NOT EXISTS frond_notes_ad AFTER DELETE ON frond_notes BEGIN
  INSERT INTO frond_notes_fts(frond_notes_fts, rowid, title, content)
    VALUES ('delete', old.rowid, old.title, old.content);
END;
CREATE TRIGGER IF NOT EXISTS frond_notes_au AFTER UPDATE ON frond_notes BEGIN
  INSERT INTO frond_notes_fts(frond_notes_fts, rowid, title, content)
    VALUES ('delete', old.rowid, old.title, old.content);
  INSERT INTO frond_notes_fts(rowid, title, content) VALUES (new.rowid, new.title, new.content);
END;

-- ─────────── 提醒 ───────────
CREATE TABLE IF NOT EXISTS frond_reminders (
  id          TEXT PRIMARY KEY,
  title       TEXT    NOT NULL,
  notes       TEXT    NOT NULL DEFAULT '',
  due_at      INTEGER,
  remind_at   INTEGER,
  is_completed INTEGER NOT NULL DEFAULT 0,
  is_deleted  INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  notified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_frond_reminders_completed ON frond_reminders(is_completed);
CREATE INDEX IF NOT EXISTS idx_frond_reminders_deleted   ON frond_reminders(is_deleted);
CREATE INDEX IF NOT EXISTS idx_frond_reminders_due       ON frond_reminders(due_at);
CREATE INDEX IF NOT EXISTS idx_frond_reminders_remind    ON frond_reminders(remind_at);
CREATE INDEX IF NOT EXISTS idx_frond_reminders_created   ON frond_reminders(created_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS frond_reminders_fts USING fts5(
  title, notes, content='frond_reminders', content_rowid='rowid'
);
CREATE TRIGGER IF NOT EXISTS frond_reminders_ai AFTER INSERT ON frond_reminders BEGIN
  INSERT INTO frond_reminders_fts(rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;
CREATE TRIGGER IF NOT EXISTS frond_reminders_ad AFTER DELETE ON frond_reminders BEGIN
  INSERT INTO frond_reminders_fts(frond_reminders_fts, rowid, title, notes)
    VALUES ('delete', old.rowid, old.title, old.notes);
END;
CREATE TRIGGER IF NOT EXISTS frond_reminders_au AFTER UPDATE ON frond_reminders BEGIN
  INSERT INTO frond_reminders_fts(frond_reminders_fts, rowid, title, notes)
    VALUES ('delete', old.rowid, old.title, old.notes);
  INSERT INTO frond_reminders_fts(rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;

-- ─────────── 启动器与使用记录 ───────────
CREATE TABLE IF NOT EXISTS frond_usage_records (
  module_id TEXT    PRIMARY KEY,
  used_at   INTEGER NOT NULL,
  use_count INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_frond_usage_records_used_at ON frond_usage_records(used_at DESC);

CREATE TABLE IF NOT EXISTS frond_usage_favorites (
  module_id  TEXT    PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS frond_launcher_docs (
  doc_id     TEXT PRIMARY KEY,
  plugin_id  TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_launcher_docs_plugin ON frond_launcher_docs(plugin_id);

CREATE TABLE IF NOT EXISTS frond_launcher_link_previews (
  url         TEXT PRIMARY KEY,
  title       TEXT,
  description TEXT,
  site_name   TEXT,
  image_path  TEXT,
  status      TEXT NOT NULL DEFAULT 'ok',
  fetched_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_launcher_link_previews_fetched
  ON frond_launcher_link_previews(fetched_at);

-- ─────────── 截图索引 / 同步状态 / 指标 / 日志 ───────────
CREATE TABLE IF NOT EXISTS frond_shot_index (
  file_path   TEXT PRIMARY KEY,
  file_name   TEXT NOT NULL,
  file_size   INTEGER NOT NULL DEFAULT 0,
  mtime       INTEGER NOT NULL,
  captured_at INTEGER NOT NULL,
  ocr_status  TEXT NOT NULL DEFAULT 'pending',
  ocr_text    TEXT
);
CREATE INDEX IF NOT EXISTS idx_frond_shot_index_captured ON frond_shot_index(captured_at DESC);

CREATE TABLE IF NOT EXISTS frond_sync_state (
  tbl        TEXT NOT NULL,
  row_key    TEXT NOT NULL,
  rev        INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (tbl, row_key)
);

CREATE TABLE IF NOT EXISTS frond_metrics_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event      TEXT NOT NULL,
  props_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_frond_metrics_events_created ON frond_metrics_events(created_at);
CREATE INDEX IF NOT EXISTS idx_frond_metrics_events_event   ON frond_metrics_events(event);

CREATE TABLE IF NOT EXISTS frond_log_entries (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ts        INTEGER NOT NULL,
  level     TEXT NOT NULL,
  scope     TEXT NOT NULL,
  msg       TEXT NOT NULL,
  stack     TEXT,
  meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_frond_log_entries_ts_desc ON frond_log_entries(ts DESC);
CREATE INDEX IF NOT EXISTS idx_frond_log_entries_scope   ON frond_log_entries(scope);
`

export const m001_frondBaseline: AppMigration = {
  version: 1,
  name: 'frond_baseline',
  up(db) {
    db.exec(BASELINE_SQL)
  }
}
