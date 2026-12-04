// @vitest-environment node
/**
 * B-15：批量重定位——按文件名（NFC/大小写不敏感）+ 大小优先匹配断链素材。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'
import { join } from 'path'
import { tmpdir } from 'os'
import { createTestDb, closeTestDb } from '../../db/__tests__/testDb'
import { PhotoDataStore } from '../PhotoDataStore'
import { photoRepository } from '../../db/repos/PhotoRepository'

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

describe('PhotoDataStore · B-15 批量重定位', () => {
  let db: Database.Database
  let store: PhotoDataStore
  let libRoot: string
  let srcDir: string
  let recoveryDir: string

  beforeEach(() => {
    db = createTestDb()
    state.db = db
    libRoot = realpathSync(mkdtempSync(join(tmpdir(), 'leaf-b15-lib-')))
    srcDir = realpathSync(mkdtempSync(join(tmpdir(), 'leaf-b15-src-')))
    recoveryDir = realpathSync(mkdtempSync(join(tmpdir(), 'leaf-b15-rec-')))
    state.root = libRoot
    store = new PhotoDataStore()
  })

  afterEach(() => {
    closeTestDb(db)
    rmSync(libRoot, { recursive: true, force: true })
    rmSync(srcDir, { recursive: true, force: true })
    rmSync(recoveryDir, { recursive: true, force: true })
  })

  it('同名多份时优先大小一致的那份，匹配后清除 missing 标记', async () => {
    const src = join(srcDir, 'Photo.PNG')
    writeFileSync(src, 'payload-123')
    const photo = store.addPhotos([src])[0]
    expect(photo).toBeTruthy()

    // 制造断链：删掉库内副本后扫描
    rmSync(photo.filePath, { force: true })
    await store.scanMissing()
    expect(photoRepository.listMissingIds()).toHaveLength(1)

    // 恢复目录里放两份同名文件，一份大小不同；应选大小一致的那份
    writeFileSync(join(recoveryDir, 'photo.png'), 'x')
    writeFileSync(join(recoveryDir, 'PHOTO.PNG'), 'payload-123')

    const r = await store.relinkMissingFromFolder(recoveryDir)
    expect(r.matched).toBe(1)
    expect(r.unmatched).toBe(0)
    expect(photoRepository.listMissingIds()).toHaveLength(0)
    const restored = store.getPhotoById(photo.id)
    expect(restored?.fileName.toLowerCase()).toBe('photo.png')
  })

  it('目录里没有同名文件时不误绑，返回未匹配清单', async () => {
    const src = join(srcDir, 'lost.png')
    writeFileSync(src, 'lost')
    const photo = store.addPhotos([src])[0]
    rmSync(photo.filePath, { force: true })
    await store.scanMissing()

    writeFileSync(join(recoveryDir, 'other.png'), 'lost')
    const r = await store.relinkMissingFromFolder(recoveryDir)
    expect(r.matched).toBe(0)
    expect(r.unmatched).toBe(1)
    expect(r.unmatchedNames).toContain('lost.png')
    expect(photoRepository.listMissingIds()).toHaveLength(1)
  })

  it('文件名改过时用内容 md5 兜底匹配，保留素材 id/元数据', async () => {
    const src = join(srcDir, 'origin.png')
    const content = 'same-bytes-different-name'
    writeFileSync(src, content)
    const photo = store.addPhotos([src])[0]
    const md5 = createHash('md5').update(content).digest('hex')
    db.prepare('UPDATE photo_photos SET hash = ? WHERE id = ?').run(md5, photo.id)
    rmSync(photo.filePath, { force: true })
    await store.scanMissing()

    writeFileSync(join(recoveryDir, 'renamed-by-user.png'), content)
    const r = await store.relinkMissingFromFolder(recoveryDir)
    expect(r.matched).toBe(1)
    expect(r.unmatched).toBe(0)
    expect(store.getPhotoById(photo.id)?.fileName.toLowerCase()).toBe('renamed-by-user.png')
  })
})
