/**
 * 软删除 / 回收站硬清理：删除、恢复、清空、按保留期清理与全库软清。
 * 由 PhotoRepository 转发，标签 usage_count 回退在硬清理事务内同步维护。
 */
import type Database from 'better-sqlite3'
import { now, chunkIds } from '../repo'
import type { TagRepository } from './TagRepository'
export function deletePhoto(db: Database.Database, id: string): boolean {
  const ts = now()
  const r = db
    .prepare(
      `UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
    )
    .run(ts, ts, id)
  return r.changes > 0
}

export function deletePhotos(db: Database.Database, ids: string[]): number {
  if (ids.length === 0) return 0
  const ts = now()
  return db.transaction(() => {
    let changes = 0
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      const r = db
        .prepare(
          `UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
        )
        .run(ts, ts, ...chunk)
      changes += r.changes
    }
    return changes
  })()
}

/** 从回收站恢复（软删除反向） */
export function restorePhotos(db: Database.Database, ids: string[]): number {
  if (ids.length === 0) return 0
  const ts = now()
  return db.transaction(() => {
    let changes = 0
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      const r = db
        .prepare(
          `UPDATE photo_photos SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NOT NULL`
        )
        .run(ts, ...chunk)
      changes += r.changes
    }
    return changes
  })()
}

/**
 * 清空回收站：硬删除行 + 孤儿标签关联 + 孤儿语义向量 + 自由网格摆放孤儿行，
 * 并回退标签 usage_count，返回被清理的 photo id
 * （调用方负责清理缩略图目录）
 */
export function clearRecycleBin(db: Database.Database, tagRepo: TagRepository): string[] {
  return purgeRecycleBinWhere(db, tagRepo, 'deleted_at IS NOT NULL', [])
}

/** B-13：按保留期清理回收站（0 = 关闭自动清理；调用方负责清缩略图） */
export function purgeRecycleBinOlderThan(
  db: Database.Database,
  tagRepo: TagRepository,
  days: number
): string[] {
  if (!Number.isFinite(days) || days <= 0) return []
  const cutoff = now() - Math.trunc(days) * 24 * 60 * 60 * 1000
  return purgeRecycleBinWhere(db, tagRepo, 'deleted_at IS NOT NULL AND deleted_at < ?', [cutoff])
}

export function purgeRecycleBinWhere(
  db: Database.Database,
  tagRepo: TagRepository,
  where: string,
  params: unknown[]
): string[] {
  const purged = db.prepare(`SELECT id FROM photo_photos WHERE ${where}`).all(...params) as Array<{
    id: string
  }>
  if (purged.length === 0) return []
  const ids = purged.map((r) => r.id)
  const tx = db.transaction(() => {
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      // 先统计待删关联的标签引用数，删完回退 usage_count（与 addTag/removeTag 维护口径一致）
      const tagCounts = db
        .prepare(
          `SELECT tag_id, COUNT(*) AS n FROM photo_tags WHERE photo_id IN (${placeholders}) GROUP BY tag_id`
        )
        .all(...chunk) as Array<{ tag_id: string; n: number }>
      db.prepare(`DELETE FROM photo_tags WHERE photo_id IN (${placeholders})`).run(...chunk)
      // 旧实现漏了自由网格坐标这张关联表 → 坐标永久残留
      db.prepare(`DELETE FROM photo_freeform_pos WHERE photo_id IN (${placeholders})`).run(...chunk)
      // 023 标注同样要跟着清：漏了就剩下一批指向不存在素材的批注，
      // 而这张表没有外键兜底（与上面两张同规则）
      db.prepare(`DELETE FROM photo_annotations WHERE photo_id IN (${placeholders})`).run(...chunk)
      // 021 语义向量也是无外键的关联数据（docstring 一直声称清它，事务里此前漏了）：
      // 孤儿向量会被 ClipEmbeddingService 的全量比对当真命中，以图搜图返回幽灵 id
      db.prepare(`DELETE FROM photo_vectors WHERE photo_id IN (${placeholders})`).run(...chunk)
      // D-15 视频镜头同样无外键；不干净会让重导入的新素材复用旧镜头行
      db.prepare(`DELETE FROM photo_video_shots WHERE photo_id IN (${placeholders})`).run(...chunk)
      db.prepare(`DELETE FROM photo_photos WHERE id IN (${placeholders})`).run(...chunk)
      for (const t of tagCounts) tagRepo.bumpUsage(t.tag_id, -t.n)
    }
  })
  tx()
  return ids
}

export function clearAllPhotos(db: Database.Database): void {
  const ts = now()
  db.prepare(`UPDATE photo_photos SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL`).run(
    ts,
    ts
  )
}
