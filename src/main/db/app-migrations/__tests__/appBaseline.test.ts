import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestAppDb } from '../../../frond/db/__tests__/testAppDb'

describe('leaf-app.db 应用域基线迁移', () => {
  let db: Database.Database

  beforeAll(() => {
    db = createTestAppDb()
  })

  afterAll(() => {
    db.close()
  })

  it('只创建应用域与 frond_ 前缀表，不创建已废弃历史表', () => {
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string
      }>
    ).map((r) => r.name)

    expect(tables).toContain('app_pref_preferences')
    for (const expected of [
      'frond_tag_tags',
      'frond_folder_folders',
      'frond_snip_snippets',
      'frond_snip_snippet_contents',
      'frond_snip_tags',
      'frond_pom_projects',
      'frond_pom_tasks',
      'frond_pom_pomodoros',
      'frond_notes',
      'frond_reminders',
      'frond_launcher_docs',
      'frond_shot_index',
      'frond_usage_records',
      'frond_calendar_events'
    ]) {
      expect(tables).toContain(expected)
    }

    for (const dead of [
      'rec_recordings',
      'ss_screenshots',
      'photo_photos',
      'wall_files',
      'lib_files',
      'music_tracks',
      'snip_snippets_fts'
    ]) {
      expect(tables).not.toContain(dead)
    }
    const allowedInfra = new Set(['app_meta', 'app_pref_preferences', 'sqlite_sequence'])
    expect(tables.filter((t) => !t.startsWith('frond_') && !allowedInfra.has(t))).toEqual([])
  })

  it('记录最新迁移版本并具备关键列', () => {
    const version = db.prepare('SELECT MAX(version) AS v FROM app_meta').get() as { v: number }
    expect(version.v).toBe(2)

    const snippetCols = (
      db.prepare('PRAGMA table_info(frond_snip_snippets)').all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(snippetCols).toEqual(
      expect.arrayContaining(['trigger', 'search_text', 'deleted_at', 'is_favorite'])
    )

    const pomRecordCols = (
      db.prepare('PRAGMA table_info(frond_pom_pomodoros)').all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(pomRecordCols).toEqual(expect.arrayContaining(['project_id', 'task_title']))

    const reminderCols = (
      db.prepare('PRAGMA table_info(frond_reminders)').all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(reminderCols).toContain('notified_at')

    const calendarCols = (
      db.prepare('PRAGMA table_info(frond_calendar_events)').all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(calendarCols).toEqual(
      expect.arrayContaining([
        'id',
        'title',
        'start_ms',
        'end_ms',
        'is_all_day',
        'location',
        'notes',
        'url'
      ])
    )
  })
})
