/**
 * 标签写入与查询（字典化写入）：单条/批量增删、整组替换、在用标签清单。
 * usage_count 与关联表在同一事务内同步维护。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import type { TagRepository } from './TagRepository'
import type { Photo } from './photoTypes'

type LoadPhoto = (id: string) => Photo | undefined
export function linkTag(
  db: Database.Database,
  tagRepo: TagRepository,
  photoId: string,
  tagName: string
): void {
  const tag = tagRepo.create(tagName) // 同名（不区分大小写）复用已有行
  db.prepare(
    `INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`
  ).run(photoId, tag.id, now())
  tagRepo.bumpUsage(tag.id, 1)
}

export function addTag(
  db: Database.Database,
  tagRepo: TagRepository,
  loadPhoto: LoadPhoto,
  id: string,
  tag: string
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  if (existing.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return existing
  linkTag(db, tagRepo, id, tag)
  return loadPhoto(id)
}

export function removeTag(
  db: Database.Database,
  tagRepo: TagRepository,
  loadPhoto: LoadPhoto,
  id: string,
  tagName: string
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  const row = db
    .prepare(
      `SELECT pt.tag_id AS tagId FROM photo_tags pt
         LEFT JOIN tag_tags tt ON tt.id = pt.tag_id
         WHERE pt.photo_id = ? AND (tt.name = ? COLLATE NOCASE OR pt.tag_id = ?)`
    )
    .get(id, tagName, tagName) as { tagId: string } | undefined
  if (!row) return existing
  db.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?`).run(id, row.tagId)
  tagRepo.bumpUsage(row.tagId, -1)
  return loadPhoto(id)
}

export function addTagToPhotos(
  db: Database.Database,
  tagRepo: TagRepository,
  ids: string[],
  tag: string
): number {
  const tx = db.transaction((idList: string[]) => {
    let count = 0
    // 批量集合 SQL（审查 P3-4）：旧实现逐张 getPhotoById（2 条 SQL）+ linkTag，
    // 500 张选择 ≈ 2500 条语句；改为两条集合语句
    const tagName = tag.trim().toLowerCase()
    const existingTag = db
      .prepare(`SELECT id FROM tag_tags WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL`)
      .get(tagName) as { id: string } | undefined
    let tagId = existingTag?.id
    if (!tagId) {
      tagId = tagRepo.create(tag.trim())?.id // 同名（不区分大小写）复用已有行
      if (!tagId) return 0
    }
    for (const id of idList) {
      const photoExists = db
        .prepare(`SELECT 1 FROM photo_photos WHERE id = ? AND deleted_at IS NULL`)
        .get(id)
      if (!photoExists) continue
      const inserted = db
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`)
        .run(id, tagId, Date.now())
      if (inserted.changes > 0) count += 1
    }
    tagRepo.bumpUsage(tagId, count)
    return count
  })
  return tx(ids)
}

/**
 * M-04：把一张素材的标签集合设为给定值（导入元数据清单用）。
 * 按不区分大小写比较，保留库内已有标签的原始大小写；多余的移除、缺的补上。
 */
export function setTags(
  db: Database.Database,
  tagRepo: TagRepository,
  loadPhoto: LoadPhoto,
  id: string,
  tagNames: string[]
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  const desired: string[] = []
  const desiredKeys = new Set<string>()
  for (const raw of tagNames) {
    const name = raw.trim().slice(0, 50)
    if (!name) continue
    const key = name.toLowerCase()
    if (desiredKeys.has(key)) continue
    desiredKeys.add(key)
    desired.push(name)
    if (desired.length >= 50) break
  }
  const currentKeys = new Set((existing.tags ?? []).map((t) => t.toLowerCase()))
  const toRemove = (existing.tags ?? []).filter((t) => !desiredKeys.has(t.toLowerCase()))
  const toAdd = desired.filter((t) => !currentKeys.has(t.toLowerCase()))
  if (toRemove.length === 0 && toAdd.length === 0) return existing
  db.transaction(() => {
    for (const name of toRemove) removeTag(db, tagRepo, loadPhoto, id, name)
    for (const name of toAdd) linkTag(db, tagRepo, id, name)
  })()
  return loadPhoto(id)
}

export function removeTagFromPhotos(
  db: Database.Database,
  tagRepo: TagRepository,
  ids: string[],
  tagName: string
): number {
  const tx = db.transaction((idList: string[]) => {
    let count = 0
    // 批量集合 SQL（审查 P3-4）：一次找出标签，逐项 DELETE 收集受影响行
    const row = db
      .prepare(`SELECT id FROM tag_tags WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL`)
      .get(tagName) as { id: string } | undefined
    if (!row) return 0
    const deleteStmt = db.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?`)
    for (const id of idList) {
      const res = deleteStmt.run(id, row.id)
      if (res.changes > 0) count += 1
    }
    tagRepo.bumpUsage(row.id, -count)
    return count
  })
  return tx(ids)
}

/** 图库在用的标签名（去重排序） */
export function getAllTags(db: Database.Database): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT tt.name AS name
         FROM photo_tags pt
         JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL`
    )
    .all() as Array<{ name: string }>
  return Array.from(new Set(rows.map((r) => r.name))).sort()
}
