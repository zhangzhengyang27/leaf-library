import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestAppDb } from '../../__tests__/testAppDb'
import { SnippetRepository } from '../SnippetRepository'
import { FolderRepository } from '../FolderRepository'
import { PomodoroRepository } from '../PomodoroRepository'
import { ProjectRepository } from '../ProjectRepository'
import { NotesRepository } from '../NotesRepository'
import { ReminderRepository } from '../ReminderRepository'
import { TagRepository } from '../TagRepository'

vi.mock('electron', () => ({
  app: {
    getPath: (key: string) => {
      if (key !== 'userData') throw new Error(`unexpected getPath(${key})`)
      if (!process.env.__LEAF_FROND_TEST_USER_DATA) throw new Error('test env not set up')
      return process.env.__LEAF_FROND_TEST_USER_DATA
    },
    getVersion: () => '0.0.0-test',
    isReady: () => true
  }
}))

describe('Frond 数据层（leaf-app.db 前缀表）', () => {
  let db: Database.Database
  let userData: string

  beforeAll(() => {
    userData = mkdtempSync(join(tmpdir(), 'leaf-frond-repos-'))
    process.env.__LEAF_FROND_TEST_USER_DATA = userData
    db = createTestAppDb()
  })

  afterAll(() => {
    db.close()
    delete process.env.__LEAF_FROND_TEST_USER_DATA
    rmSync(userData, { recursive: true, force: true })
  })

  it('代码片段 CRUD、搜索投影、标签与回收站', () => {
    const tags = new TagRepository(db)
    const tag = tags.create('work', { color: '#3297ff' })
    const repo = new SnippetRepository(db)

    const created = repo.addSnippet({
      name: 'console.log',
      description: '调试日志',
      trigger: ';log',
      tagIds: [tag.id],
      isDeleted: false,
      isFavorites: false,
      contents: [{ id: '', label: 'TS', value: 'console.log($1)', language: 'ts' }]
    })
    expect(created.id).toBeTruthy()
    expect(created.contents[0]?.value).toBe('console.log($1)')
    // 落盘内容应为加密串，search_text 为明文投影
    const raw = db
      .prepare('SELECT value FROM frond_snip_snippet_contents WHERE snippet_id = ?')
      .get(created.id) as { value: string }
    expect(raw.value.startsWith('enc:')).toBe(true)

    expect(repo.getSnippets({ search: 'console' })).toHaveLength(1)
    expect(repo.getSnippets({ search: ';log' })).toHaveLength(1)
    expect(repo.getSnippets({ tagId: tag.id })).toHaveLength(1)
    expect(repo.quickSearch('console', 3).map((s) => s.id)).toContain(created.id)

    const updated = repo.updateSnippet(created.id, {
      name: 'logger',
      isFavorites: true,
      contents: [{ id: '', label: 'TS', value: 'console.info($1)', language: 'ts' }]
    })
    expect(updated?.name).toBe('logger')
    expect(updated?.isFavorites).toBe(true)
    expect(repo.getSnippets({ search: 'info' })).toHaveLength(1)

    const dup = repo.duplicateSnippet(created.id)
    expect(dup?.id).not.toBe(created.id)
    repo.deleteSnippet(created.id)
    expect(repo.getSnippets({ isDeleted: true }).map((s) => s.id)).toContain(created.id)
    repo.restoreSnippet(created.id)
    expect(repo.getSnippets({ isDeleted: false }).map((s) => s.id)).toContain(created.id)
    expect(repo.getStatistics()).toMatchObject({ total: 2, trash: 0 })
  })

  it('文件夹树与片段文件夹删除解绑', () => {
    const folders = new FolderRepository(db)
    const root = folders.addFolder({
      name: 'root',
      parentId: null,
      icon: null,
      defaultLanguage: 'plaintext',
      isOpen: false,
      orderIndex: 0
    })
    const child = folders.addFolder({
      name: 'child',
      parentId: root.id,
      icon: null,
      defaultLanguage: 'plaintext',
      isOpen: false,
      orderIndex: 0
    })
    expect(folders.getFolderTree()[0]?.children[0]?.id).toBe(child.id)

    const snippets = new SnippetRepository(db)
    const s = snippets.addSnippet({
      name: 'in-folder',
      folderId: child.id,
      tagIds: [],
      isDeleted: false,
      isFavorites: false,
      contents: [{ id: '', label: 'code', value: 'x', language: 'plaintext' }]
    })
    expect(folders.deleteFolder(root.id)).toBe(true)
    expect(snippets.getSnippetById(s.id)?.folderId).toBeNull()
  })

  it('番茄钟任务、项目、记录与统计', () => {
    const projects = new ProjectRepository(db)
    const project = projects.add('Leaf', '#3297ff')
    const pom = new PomodoroRepository(db)
    const task = pom.addTask('写合并计划', { projectId: project.id, estimateMs: 1500000 })
    expect(pom.getTasks().map((t) => t.id)).toContain(task.id)

    const rec = pom.addRecord({
      type: 'work',
      duration: 1500000,
      taskId: task.id,
      completedAt: Date.now()
    })
    expect(rec.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(pom.getRecords()).toHaveLength(1)
    expect(pom.getTodayRecords()).toHaveLength(1)
    pom.completeTask(task.id)
    expect(pom.getTasks().find((t) => t.id === task.id)?.completed).toBe(true)

    const before = pom.getSettings()
    pom.saveSettings({ workDuration: 30 })
    expect(pom.getSettings().workDuration).toBe(30)
    expect(pom.getSettings().shortBreakDuration).toBe(before.shortBreakDuration)
  })

  it('笔记与提醒 CRUD', () => {
    const notes = new NotesRepository(db)
    const folder = notes.addFolder('收件箱')
    const note = notes.addNote({ content: '# 标题\n正文', folderId: folder.id })
    expect(note.title).toContain('标题')
    notes.updateNote(note.id, { isPinned: true, content: '更新后的正文' })
    expect(notes.getNoteById(note.id)?.isPinned).toBe(true)
    expect(notes.togglePin(note.id)?.isPinned).toBe(false)
    notes.trashNote(note.id)
    expect(notes.getStatistics()).toMatchObject({ trash: 1 })
    notes.restoreNote(note.id)
    notes.deleteFolder(folder.id)
    expect(notes.getNoteById(note.id)?.folderId).toBeNull()

    const reminders = new ReminderRepository(db)
    const r = reminders.create({ title: '发版', notes: '检查门禁', dueAt: Date.now() + 1000 })
    expect(reminders.list().map((x) => x.id)).toContain(r.id)
    reminders.update(r.id, { title: '发版检查' })
    expect(reminders.get(r.id)?.title).toBe('发版检查')
    reminders.complete(r.id)
    expect(reminders.countActive()).toBe(0)
    reminders.markNotified(r.id)
    expect(reminders.get(r.id)?.notifiedAt).toBeTypeOf('number')
  })
})
