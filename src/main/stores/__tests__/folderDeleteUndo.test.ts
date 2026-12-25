// @vitest-environment node
/**
 * B-02：PhotoDataStore 撤销窗口（12 秒容错、最近 10 个快照）。
 * 仓库层快照/恢复已在 db/__tests__/folderDeleteUndo.test.ts 钉住，这里只测
 * 内存窗口的 TTL、一次性消费与容量上限。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { createTestDb, closeTestDb } from '../../db/__tests__/testDb'
import { PhotoDataStore } from '../PhotoDataStore'
import { PhotoFolderRepository } from '../../db/repos/PhotoFolderRepository'
import { PhotoRepository } from '../../db/repos/PhotoRepository'

const state = vi.hoisted(() => ({
  root: '',
  db: null as unknown as import('better-sqlite3').Database
}))

vi.mock('../../db/database', () => ({
  database: {
    get handle() {
      return state.db
    }
  }
}))

vi.mock('../../modules/libraryRegistry', () => ({
  activeRoot: () => state.root,
  activeSubdir: (name: string) => state.root + '/' + name,
  listLibraries: () => []
}))

describe('PhotoDataStore · 文件夹删除撤销窗口', () => {
  let db: Database.Database
  let store: PhotoDataStore
  let root: string

  beforeEach(() => {
    db = createTestDb()
    state.db = db
    root = mkdtempSync(join(tmpdir(), 'leaf-folder-undo-'))
    state.root = root
    store = new PhotoDataStore()
  })
  afterEach(() => {
    vi.useRealTimers()
    closeTestDb(db)
    rmSync(root, { recursive: true, force: true })
  })

  it('删除返回 token；撤销恢复文件夹树与素材归属，且 token 只能用一次', () => {
    const folder = store.createPhotoFolder('待删')
    const child = store.createPhotoFolder('子夹', folder.id)
    const photo = new PhotoRepository(db).addPhoto(join(root, 'a.png'))
    new PhotoFolderRepository(db).assignPhotos(child.id, [photo.id])

    const result = store.deletePhotoFolder(folder.id, true)
    expect(result.ok).toBe(true)
    expect(result.undoToken).toBeTruthy()
    expect(result.impact).toMatchObject({ folderCount: 2, photoCount: 1 })

    expect(store.restorePhotoFolder(result.undoToken!)).toBe(true)
    expect(
      store
        .listPhotoFolders()
        .map((f) => f.id)
        .sort()
    ).toEqual([folder.id, child.id].sort())
    expect(new PhotoRepository(db).getPhotoById(photo.id)?.folderId).toBe(child.id)

    // 一次性消费：重复点“撤销”不能二次改库
    expect(store.restorePhotoFolder(result.undoToken!)).toBe(false)
  })

  it('超过窗口（12 秒）后拒绝撤销', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T00:00:00Z'))
    const folder = store.createPhotoFolder('过期')
    const result = store.deletePhotoFolder(folder.id)
    expect(result.undoToken).toBeTruthy()

    vi.advanceTimersByTime(12_001)
    expect(store.restorePhotoFolder(result.undoToken!)).toBe(false)
    expect(store.listPhotoFolders()).toHaveLength(0)
  })

  it('切换素材库后拒绝把旧库文件夹恢复到新库', () => {
    const folder = store.createPhotoFolder('旧库夹')
    const token = store.deletePhotoFolder(folder.id).undoToken
    expect(token).toBeTruthy()

    const otherRoot = mkdtempSync(join(tmpdir(), 'leaf-folder-other-'))
    try {
      state.root = otherRoot
      expect(store.restorePhotoFolder(token!)).toBe(false)
    } finally {
      rmSync(otherRoot, { recursive: true, force: true })
    }
  })

  it('最多保留 10 个快照：第 11 次删除挤掉最早一个', () => {
    const tokens: string[] = []
    for (let i = 0; i < 11; i++) {
      const folder = store.createPhotoFolder(`夹${i}`)
      const token = store.deletePhotoFolder(folder.id).undoToken
      expect(token).toBeTruthy()
      tokens.push(token!)
    }
    expect(store.restorePhotoFolder(tokens[0])).toBe(false)
    expect(store.restorePhotoFolder(tokens[10])).toBe(true)
  })
})
