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
    isPackaged: false,
    getAppPath: () => userDataDir.value,
    getPath: (name: string) =>
      name === 'userData' || name === 'appData' ? userDataDir.value : userDataDir.value
  }
}))

vi.mock('../../../db/backup', () => ({
  backupDatabase: vi.fn(() => ({ created: true, path: 'test-backup.db' })),
  restoreDatabaseSnapshot: vi.fn()
}))

vi.mock('../../../services/LogService', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { appDatabase, setAppDatabasePath, uninstallAppDatabase } from '../../../db/appDatabase'
import { backupDatabase } from '../../../db/backup'
import { FrondImportService } from '../FrondImportService'
import { ClipboardHistoryStore } from '../ClipboardHistoryService'
import { PluginRegistryService } from '../PluginRegistryService'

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
    // appDatabase.open 的自动迁移快照也会走 backupDatabase，计数从这里开始
    vi.mocked(backupDatabase).mockClear()
  })

  afterEach(() => {
    uninstallAppDatabase()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('dryRun 只统计不写入', () => {
    const progress: string[] = []
    const report = new FrondImportService().run({
      sourcePath,
      dryRun: true,
      onProgress: (p) => progress.push(p.phase)
    })
    expect(report.ok).toBe(true)
    expect(report.tables.find((t) => t.sourceTable === 'snip_snippets')?.total).toBe(1)
    expect(report.tables.find((t) => t.sourceTable === 'snip_snippets')?.imported).toBe(0)
    expect(report.preferences).toBe(2)
    expect(report.backupPath).toBeUndefined()
    expect(vi.mocked(backupDatabase)).not.toHaveBeenCalled()
    expect(progress).toContain('clipboard')
    expect(progress).toContain('plugins')
    expect(progress[progress.length - 1]).toBe('done')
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

  it('overwrite 覆盖同名记录并保留当前库非冲突数据', () => {
    const svc = new FrondImportService()
    const first = svc.run({ sourcePath })
    expect(first.conflictPolicy).toBe('skip')
    const db = appDatabase.handle
    db.prepare('UPDATE frond_snip_snippets SET title = ? WHERE id = ?').run('用户改名', 's1')
    db.prepare(
      `INSERT INTO frond_notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run('n-local', '本地新增', '本地', 3, 4)

    // 修改旧库标题与同名偏好
    const legacy = new Database(sourcePath)
    legacy.prepare('UPDATE snip_snippets SET title = ? WHERE id = ?').run('旧库标题', 's1')
    legacy
      .prepare('UPDATE pref_preferences SET value = ? WHERE key = ?')
      .run('legacy-new', 'app.existing')
    legacy.close()

    const second = svc.run({ sourcePath, conflictPolicy: 'overwrite' })
    expect(second.ok).toBe(true)
    expect(second.conflictPolicy).toBe('overwrite')
    expect(second.tables.find((t) => t.sourceTable === 'snip_snippets')).toMatchObject({
      total: 1,
      imported: 1,
      skipped: 0
    })
    expect(db.prepare('SELECT title FROM frond_snip_snippets WHERE id = ?').get('s1')).toEqual({
      title: '旧库标题'
    })
    expect(
      db.prepare('SELECT value FROM app_pref_preferences WHERE key = ?').get('app.existing')
    ).toEqual({ value: 'legacy-new' })
    expect(db.prepare('SELECT title FROM frond_notes WHERE id = ?').get('n-local')).toEqual({
      title: '本地新增'
    })
    expect(db.prepare('SELECT title FROM frond_notes WHERE id = ?').get('n1')).toEqual({
      title: '笔记一'
    })
  })

  it('备份失败时中止导入且不写库', () => {
    vi.mocked(backupDatabase).mockReturnValueOnce({ created: false, path: '' } as never)
    const svc = new FrondImportService()
    expect(() => svc.run({ sourcePath })).toThrow(/备份当前应用域数据库失败/)
    expect(
      appDatabase.handle.prepare('SELECT COUNT(*) AS n FROM frond_snip_snippets').get()
    ).toEqual({ n: 0 })
  })

  it('迁移旧启动器插件目录：跳过内置、保留停用状态、尊重冲突策略', () => {
    // 旧 userData 与当前 userData 分属不同目录（真实迁移场景）
    const legacyDir = join(tempDir, 'legacy-userdata')
    mkdirSync(legacyDir, { recursive: true })
    const legacySource = createLegacyDb(legacyDir)
    const legacyRoot = join(legacyDir, 'launcher-plugins', 'com.probe.legacy')
    mkdirSync(legacyRoot, { recursive: true })
    writeFileSync(
      join(legacyRoot, 'plugin.json'),
      JSON.stringify({
        id: 'com.probe.legacy',
        name: '旧插件',
        version: '1.0.0',
        main: 'index.html',
        commands: [{ code: 'hello', title: 'Hello', mode: 'view' }]
      })
    )
    writeFileSync(join(legacyRoot, 'index.html'), '<!doctype html><html><body>ok</body></html>')
    // 旧内置插件与当前内置同版本，应跳过（不导入为本地插件）
    for (const builtinId of ['com.frond.timestamp', 'com.frond.qrcode']) {
      const builtin = join(legacyDir, 'launcher-plugins', builtinId)
      mkdirSync(builtin, { recursive: true })
      writeFileSync(
        join(builtin, 'plugin.json'),
        JSON.stringify({ id: builtinId, name: '内置', version: '2.0.0', main: 'index.html' })
      )
      writeFileSync(join(builtin, 'index.html'), '<!doctype html>')
    }
    writeFileSync(
      join(legacyDir, 'launcher-plugins', 'installed.json'),
      JSON.stringify([{ id: 'com.probe.legacy', enabled: false }])
    )

    const svc = new FrondImportService()
    const dry = svc.run({ sourcePath: legacySource, dryRun: true })
    expect(dry.plugins).toBe(1)
    expect(dry.pluginsSkipped).toBe(2)

    const report = svc.run({ sourcePath: legacySource })
    expect(report.ok).toBe(true)
    expect(report.plugins).toBe(1)
    expect(report.pluginsSkipped).toBe(2)

    const registry = new PluginRegistryService()
    const plugin = registry.get('com.probe.legacy')
    expect(plugin).toMatchObject({
      id: 'com.probe.legacy',
      enabled: false,
      version: '1.0.0',
      installMeta: { origin: 'local' }
    })

    // 再跑 skip：已安装，跳过
    const second = svc.run({ sourcePath: legacySource, conflictPolicy: 'skip' })
    expect(second.plugins).toBe(0)
    expect(second.pluginsSkipped).toBe(3)

    // 更新旧目录版本后 overwrite：覆盖更新
    writeFileSync(
      join(legacyRoot, 'plugin.json'),
      JSON.stringify({
        id: 'com.probe.legacy',
        name: '旧插件',
        version: '1.1.0',
        main: 'index.html',
        commands: [{ code: 'hello', title: 'Hello', mode: 'view' }]
      })
    )
    const third = svc.run({ sourcePath: legacySource, conflictPolicy: 'overwrite' })
    expect(third.plugins).toBe(1)
    registry.list(true)
    expect(registry.get('com.probe.legacy')?.version).toBe('1.1.0')
  })
})
