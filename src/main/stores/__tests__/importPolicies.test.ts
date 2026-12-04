// @vitest-environment node
/**
 * C-14/C-15：重复导入四策略 + 逐文件失败回调
 *
 * 与 d020TrashGuard 同一套边界 mock（内存库 + 临时库根），跑 PhotoDataStore 真代码。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { createTestDb, closeTestDb } from '../../db/__tests__/testDb'
import { PhotoDataStore } from '../PhotoDataStore'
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

describe('PhotoDataStore · C-14 重复导入策略 / C-15 失败回调', () => {
  let db: Database.Database
  let store: PhotoDataStore
  let libRoot: string
  let srcDir: string
  let src: string

  beforeEach(() => {
    db = createTestDb()
    state.db = db
    libRoot = realpathSync(mkdtempSync(join(tmpdir(), 'leaf-c14-lib-')))
    srcDir = realpathSync(mkdtempSync(join(tmpdir(), 'leaf-c14-src-')))
    state.root = libRoot
    store = new PhotoDataStore()
    src = join(srcDir, 'same.png')
    writeFileSync(src, 'v1')
  })

  afterEach(() => {
    closeTestDb(db)
    rmSync(libRoot, { recursive: true, force: true })
    rmSync(srcDir, { recursive: true, force: true })
  })

  it('skip：第二次导入同源文件跳过，并回调 onSkipped', () => {
    const first = store.addPhotos([src])
    expect(first).toHaveLength(1)
    const skipped: string[] = []
    const second = store.addPhotos([src], undefined, {
      duplicatePolicy: 'skip',
      onSkipped: (p) => skipped.push(p)
    })
    expect(second).toHaveLength(0)
    expect(skipped).toEqual([src])
    expect(new PhotoRepository(db).getPhotoCount()).toBe(1)
  })

  it('keepBoth：同源文件再拷一份，两行两个文件', () => {
    const first = store.addPhotos([src])[0]
    const second = store.addPhotos([src], undefined, { duplicatePolicy: 'keepBoth' })
    expect(second).toHaveLength(1)
    expect(second[0].id).not.toBe(first.id)
    expect(second[0].filePath).not.toBe(first.filePath)
    expect(new PhotoRepository(db).getPhotoCount()).toBe(2)
  })

  it('replace：保留原行 id/元数据，只换文件', () => {
    const first = store.addPhotos([src])[0]
    writeFileSync(src, 'v2-new-content')
    const replaced = store.addPhotos([src], undefined, { duplicatePolicy: 'replace' })
    expect(replaced).toHaveLength(1)
    expect(replaced[0].id).toBe(first.id)
    expect(replaced[0].filePath).not.toBe(first.filePath)
    expect(new PhotoRepository(db).getPhotoCount()).toBe(1)
  })

  it('metadataOnly：不新增行，只补宽高', () => {
    const first = store.addPhotos([src])[0]
    expect(first.width ?? null).toBeNull()
    const out = store.addPhotos([src], new Map([[src, { width: 123, height: 45 }]]), {
      duplicatePolicy: 'metadataOnly'
    })
    expect(out).toHaveLength(0)
    const after = new PhotoRepository(db).getPhotoById(first.id)!
    expect(after.width).toBe(123)
    expect(after.height).toBe(45)
    expect(new PhotoRepository(db).getPhotoCount()).toBe(1)
  })

  it('B-20: 0 字节文件在入口被拒绝并给原因', () => {
    const empty = join(srcDir, 'empty.png')
    writeFileSync(empty, '')
    const reasons: string[] = []
    const out = store.addPhotos([empty], undefined, {
      onFailure: (_p, reason) => reasons.push(reason)
    })
    expect(out).toHaveLength(0)
    expect(reasons.some((r) => r.includes('0 字节'))).toBe(true)
    expect(new PhotoRepository(db).getPhotoCount()).toBe(0)
  })

  it('B-13: 超过保留期的回收站素材被清理，未超期的保留', () => {
    const old = store.addPhotos([src])[0]
    const freshSrc = join(srcDir, 'fresh.png')
    writeFileSync(freshSrc, 'fresh')
    const fresh = store.addPhotos([freshSrc])[0]
    store.deletePhotos([old.id, fresh.id])
    const oldTs = Date.now() - 40 * 24 * 60 * 60 * 1000
    db.prepare('UPDATE photo_photos SET deleted_at = ? WHERE id = ?').run(oldTs, old.id)
    const purged = store.purgeRecycleBinOlderThan(30)
    expect(purged).toContain(old.id)
    expect(purged).not.toContain(fresh.id)
    const left = new PhotoRepository(db).getRecycleBinPhotos().map((p) => p.id)
    expect(left).toEqual([fresh.id])
  })

  it('不可达/敏感路径走 onFailure，不静默', () => {
    const failures: string[] = []
    store.addPhotos([join(srcDir, 'missing.png'), join(srcDir, '.ssh', 'id_rsa')], undefined, {
      onFailure: (_p, reason) => failures.push(reason)
    })
    expect(failures).toHaveLength(2)
    expect(failures.some((r) => r.includes('普通文件'))).toBe(true)
    expect(failures.some((r) => r.includes('凭据'))).toBe(true)
  })
})
