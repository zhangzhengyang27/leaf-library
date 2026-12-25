/**
 * B-02：文件夹删除影响预览 / 10 秒撤销快照。
 *
 * 覆盖：子树计数、活跃/回收站素材区分、删除后归属清空、恢复后文件夹树/
 * 素材归属/回收站状态/自由网格坐标原样回来、重复恢复被拒绝。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'
import { PhotoFolderRepository } from '../repos/PhotoFolderRepository'
import { PhotoRepository } from '../repos/PhotoRepository'

describe('PhotoFolderRepository · 删除影响与撤销', () => {
  let db: Database.Database
  let folders: PhotoFolderRepository
  let photos: PhotoRepository

  beforeEach(() => {
    db = createTestDb()
    folders = new PhotoFolderRepository(db)
    photos = new PhotoRepository(db)
  })
  afterEach(() => closeTestDb(db))

  it('影响预览区分活跃/回收站素材；删除后可完整恢复', () => {
    const parent = folders.create('父文件夹')
    const child = folders.create('子文件夹', parent.id)
    const active = photos.addPhoto('/active.jpg', { kind: 'image' })
    const trashed = photos.addPhoto('/trashed.jpg', { kind: 'image' })
    folders.assignPhotos(child.id, [active.id, trashed.id])
    photos.deletePhotos([trashed.id])
    const trashedAt = (
      db.prepare(`SELECT deleted_at FROM photo_photos WHERE id = ?`).get(trashed.id) as {
        deleted_at: number
      }
    ).deleted_at
    db.prepare(
      `INSERT INTO photo_freeform_pos (folder_id, photo_id, x, y, scale) VALUES (?, ?, ?, ?, ?)`
    ).run(child.id, active.id, 12.5, -8, 1.25)

    expect(folders.getDeleteImpact(parent.id)).toEqual({
      folderCount: 2,
      childFolderCount: 1,
      photoCount: 1,
      trashedPhotoCount: 1
    })

    const snapshot = folders.snapshotForDelete(parent.id)
    expect(snapshot?.folders).toHaveLength(2)
    expect(snapshot?.photos).toHaveLength(2)
    expect(snapshot?.freeform).toHaveLength(1)

    expect(folders.remove(parent.id, true)).toBe(true)
    expect(folders.getById(parent.id)).toBeUndefined()
    expect(folders.getById(child.id)).toBeUndefined()
    expect(
      db.prepare(`SELECT COUNT(*) AS n FROM photo_freeform_pos WHERE folder_id = ?`).get(child.id)
    ).toEqual({ n: 0 })

    // 活跃素材进回收站，已在回收站的保持原状态；两者都脱离文件夹
    const afterDelete = db
      .prepare(`SELECT id, folder_id, deleted_at FROM photo_photos ORDER BY id`)
      .all() as Array<{ id: string; folder_id: string | null; deleted_at: number | null }>
    expect(afterDelete.find((r) => r.id === active.id)).toMatchObject({
      folder_id: null,
      deleted_at: expect.any(Number)
    })
    expect(afterDelete.find((r) => r.id === trashed.id)).toMatchObject({
      folder_id: null,
      deleted_at: trashedAt
    })

    expect(folders.restoreDeleteSnapshot(snapshot!)).toBe(true)
    expect(folders.getById(parent.id)?.name).toBe('父文件夹')
    expect(folders.getById(child.id)?.parentId).toBe(parent.id)
    expect(photos.getPhotoById(active.id)?.folderId).toBe(child.id)
    // 回收站里的那条恢复后仍是回收站状态，不能“顺手复活”
    expect(
      db.prepare(`SELECT folder_id, deleted_at FROM photo_photos WHERE id = ?`).get(trashed.id)
    ).toEqual({ folder_id: child.id, deleted_at: trashedAt })
    expect(
      db
        .prepare(`SELECT x, y, scale FROM photo_freeform_pos WHERE folder_id = ? AND photo_id = ?`)
        .get(child.id, active.id)
    ).toEqual({ x: 12.5, y: -8, scale: 1.25 })

    // 同一个快照只能恢复一次：目标 id 已存在时拒绝，避免覆盖用户在撤销窗口内新建的结构
    expect(folders.restoreDeleteSnapshot(snapshot!)).toBe(false)
  })

  it('不存在的文件夹返回 null/false', () => {
    expect(folders.getDeleteImpact('missing')).toBeNull()
    expect(folders.snapshotForDelete('missing')).toBeNull()
    expect(folders.remove('missing')).toBe(false)
  })
})
