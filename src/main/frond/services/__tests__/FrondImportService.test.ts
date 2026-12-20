import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { createCipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const userDataDir = vi.hoisted(() => {
  // vi.hoisted 中不能用 node:fs，占位值在 beforeEach 覆盖
  return { value: '' as string }
})

vi.mock('electron', () => ({
  app: {
    isReady: () => true,
    getPath: (name: string) =>
      name === 'userData' || name === 'appData' ? userDataDir.value : userDataDir.value
  }
}))

vi.mock('../../../db/backup', () => ({
  backupDatabase: () => ({ created: true, path: 'test-backup.db' }),
  restoreDatabaseSnapshot: vi.fn()
}))

vi.mock('../../../services/LogService', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { appDatabase, setAppDatabasePath, uninstallAppDatabase } from '../../../db/appDatabase'
import { FrondImportService } from '../FrondImportService'
import { ClipboardHistoryStore } from '../ClipboardHistoryService'

function encryptLegacy(key: Buffer, text: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return `enc:${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')}`
}

function createLegacyDb(dir: string): string {
  const sourcePath = join(dir, 'frond.db')
  const db = new Database(sourcePath)
  db.exec(`
    CREATE TABLE pref_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER);
    CREATE TABLE snip_snippets (
      id TEXT PRIMARY KEY, folder_id TEXT, title TEXT NOT NULL, description TEXT, content TEXT,
      language TEXT, trigger TEXT, is_favorite INTEGER DEFAULT 0, usage_count INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
    );
    CREATE TABLE snip_snippet_contents (
      id TEXT PRIMARY KEY, snippet_id TEXT NOT NULL, label TEXT, language TEXT,
      content_type TEXT DEFAULT 'text', value TEXT NOT NULL, sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE notes (
      id TEXT PRIMARY KEY, folder_id TEXT, title TEXT, content TEXT, is_pinned INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
    );
    CREATE TABLE reminders (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT, due_at INTEGER, remind_at INTEGER,
      is_completed INTEGER DEFAULT 0, completed_at INTEGER, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, deleted_at INTEGER
    );
  `)
  db.prepare('INSERT INTO pref_preferences (key, value, updated_at) VALUES (?, ?, ?)').run(
    'app.theme',
    'dark',
    100
  )
  db.prepare('INSERT INTO pref_preferences (key, value, updated_at) VALUES (?, ?, ?)').run(
    'app.existing',
    'legacy-value',
    100
  )
  db.prepare(
    `INSERT INTO snip_snippets (id, title, description, content, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('s1', '签名', 'desc', 'hello', 'text', 1, 2)
  db.prepare(
    `INSERT INTO snip_snippet_contents (id, snippet_id, label, language, content_type, value, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('c1', 's1', '默认', 'text', 'text', 'hello', 0)
  db.prepare(
    `INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
  ).run('n1', '笔记一', '正文', 1, 2)
  db.prepare(
    `INSERT INTO reminders (id, title, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
  ).run('r1', '提醒一', '', 1, 2)
  db.close()
  return sourcePath
}

describe('FrondImportService', () => {
  let tempDir: string
  let sourcePath: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'leaf-frond-import-'))
    userDataDir.value = tempDir
    setAppDatabasePath(join(tempDir, 'leaf-app.db'))
    appDatabase.open()
    appDatabase.handle
      .prepare('INSERT INTO app_pref_preferences (key, value, updated_at) VALUES (?, ?, ?)')
      .run('app.existing', 'leaf-value', 200)
    sourcePath = createLegacyDb(tempDir)
  })

  afterEach(() => {
    uninstallAppDatabase()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('dryRun 只统计不写入', () => {
    const report = new FrondImportService().run({ sourcePath, dryRun: true })
    expect(report.ok).toBe(true)
    expect(report.tables.find((t) => t.sourceTable === 'snip_snippets')?.total).toBe(1)
    expect(report.tables.find((t) => t.sourceTable === 'snip_snippets')?.imported).toBe(0)
    expect(report.preferences).toBe(2)
    expect(
      appDatabase.handle.prepare('SELECT COUNT(*) AS n FROM frond_snip_snippets').get()
    ).toEqual({
      n: 0
    })
  })

  it('完整导入、幂等重跑、偏好只补缺', () => {
    const svc = new FrondImportService()
    const first = svc.run({ sourcePath })
    expect(first.ok).toBe(true)
    expect(first.backupPath).toBe('test-backup.db')
    expect(first.totalRows).toBe(4)
    expect(first.preferences).toBe(1) // app.existing 已存在被跳过，只导入 app.theme

    const db = appDatabase.handle
    expect(db.prepare('SELECT title FROM frond_snip_snippets WHERE id = ?').get('s1')).toEqual({
      title: '签名'
    })
    expect(
      db.prepare('SELECT value FROM frond_snip_snippet_contents WHERE id = ?').get('c1')
    ).toEqual({
      value: 'hello'
    })
    expect(
      db.prepare('SELECT value FROM app_pref_preferences WHERE key = ?').get('app.existing')
    ).toEqual({
      value: 'leaf-value'
    })
    expect(
      db.prepare('SELECT value FROM app_pref_preferences WHERE key = ?').get('app.theme')
    ).toEqual({
      value: 'dark'
    })

    // 源库只读未改动
    const legacy = new Database(sourcePath, { readonly: true })
    expect(legacy.prepare('SELECT COUNT(*) AS n FROM snip_snippets').get()).toEqual({ n: 1 })
    legacy.close()

    // 重跑：目标表已有数据整表跳过，不覆盖用户新数据
    db.prepare('UPDATE frond_snip_snippets SET title = ? WHERE id = ?').run('用户改名', 's1')
    const second = svc.run({ sourcePath })
    expect(second.ok).toBe(true)
    expect(second.totalRows).toBe(0)
    expect(second.preferences).toBe(0)
    expect(second.tables.find((t) => t.sourceTable === 'snip_snippets')).toMatchObject({
      total: 1,
      imported: 0,
      skipped: 1
    })
    expect(db.prepare('SELECT title FROM frond_snip_snippets WHERE id = ?').get('s1')).toEqual({
      title: '用户改名'
    })
  })

  it('迁移旧 Frond 剪贴板历史（旧密钥解密、去重、保留置顶与时间）', () => {
    const legacyKey = randomBytes(32)
    writeFileSync(join(tempDir, '.frond-key'), legacyKey.toString('hex'), 'utf8')
    mkdirSync(join(tempDir, 'clipboard-history'), { recursive: true })
    writeFileSync(
      join(tempDir, 'clipboard-history', 'index.json'),
      JSON.stringify([
        {
          id: 'old1',
          kind: 'text',
          text: encryptLegacy(legacyKey, '旧剪贴板一'),
          pinned: true,
          createdAt: 1000
        },
        {
          id: 'old2',
          kind: 'link',
          text: encryptLegacy(legacyKey, 'https://example.com'),
          createdAt: 2000
        },
        {
          id: 'old3',
          kind: 'image',
          filePath: 'missing.png',
          createdAt: 3000
        }
      ]),
      'utf8'
    )

    const svc = new FrondImportService()
    const report = svc.run({ sourcePath })
    expect(report.ok).toBe(true)
    expect(report.clipboardEntries).toBe(2)
    expect(report.warnings).toEqual([])

    const store = new ClipboardHistoryStore({ dir: join(tempDir, 'clipboard-history') })
    const entries = store.list()
    expect(entries.map((e) => e.text)).toEqual(['旧剪贴板一', 'https://example.com'])
    expect(entries[0]).toMatchObject({ text: '旧剪贴板一', pinned: true, createdAt: 1000 })

    // 幂等重跑：同文本不重复导入
    const second = svc.run({ sourcePath })
    expect(second.clipboardEntries).toBe(0)
  })
})
