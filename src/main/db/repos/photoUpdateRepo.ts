/**
 * 单条素材更新：部分字段更新、标签整组替换（事务内维护 usage_count）与替换文件。
 * 由 PhotoRepository 转发。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import type { TagRepository } from './TagRepository'
import { extOfFileName } from '../../../shared/colorHue'
import type { AssetKind } from '@shared/assetTypes'
import type { Photo } from './photoTypes'

type LoadPhoto = (id: string) => Photo | undefined

/**
 * 部分更新。合同收窄（审查 P3-5）：旧签名 Partial<Photo> 会误导调用方以为
 * 任意字段都能落库，实际只有下列字段被持久化，其余静默丢弃。
 */
export function updatePhoto(
  db: Database.Database,
  tagRepo: TagRepository,
  loadPhoto: LoadPhoto,
  id: string,
  updates: Partial<
    Pick<Photo, 'width' | 'height' | 'isFavorite' | 'lastViewedAt' | 'sourceUrl' | 'tags'>
  >
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  const ts = now()
  const next: Photo = { ...existing, ...updates, id }

  const sets: string[] = ['width = ?', 'height = ?', 'is_favorite = ?', 'updated_at = ?']
  const args: unknown[] = [next.width ?? null, next.height ?? null, next.isFavorite ? 1 : 0, ts]
  // 仅当显式传入 lastViewedAt 时更新（避免评分/标签等更新把查看时间洗掉）
  if (updates.lastViewedAt !== undefined) {
    sets.push('last_viewed_at = ?')
    args.push(updates.lastViewedAt ?? null)
  }
  // 六轮：检查器来源链接（Eagle http:// 字段）
  if (updates.sourceUrl !== undefined) {
    sets.push('source_url = ?')
    args.push(updates.sourceUrl ?? null)
  }
  args.push(id)
  db.prepare(`UPDATE photo_photos SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`).run(
    ...args
  )

  if (updates.tags !== undefined) {
    const tags = updates.tags
    // 整组替换包进事务；旧实现只 DELETE+重插、不维护 usage_count，
    // 导致标签统计与实际关联永久脱钩
    const tx = db.transaction(() => {
      const beforeRows = db
        .prepare(`SELECT tag_id FROM photo_tags WHERE photo_id = ?`)
        .all(id) as Array<{ tag_id: string }>
      const before = new Map<string, number>()
      for (const r of beforeRows) before.set(r.tag_id, (before.get(r.tag_id) ?? 0) + 1)

      db.prepare(`DELETE FROM photo_tags WHERE photo_id = ?`).run(id)
      const ins = db.prepare(
        `INSERT OR IGNORE INTO photo_tags (photo_id, tag_id, created_at) VALUES (?, ?, ?)`
      )
      const after = new Set<string>()
      for (const name of tags) {
        const tagId = tagRepo.create(name).id
        ins.run(id, tagId, ts)
        after.add(tagId)
      }
      // 按差集回退/推进计数（与 addTag/removeTag 同口径）
      for (const [tagId, count] of before) {
        if (!after.has(tagId)) tagRepo.bumpUsage(tagId, -count)
      }
      for (const tagId of after) {
        if (!before.has(tagId)) tagRepo.bumpUsage(tagId, 1)
      }
    })
    tx()
  }

  return loadPhoto(id)
}

/**
 * round20：替换文件（保留所有元数据：标签/评分/描述/文件夹/来源等）。
 * 仅更新文件相关字段：file_path / file_name / file_size / width / height /
 * hash / phash / thumb_status / kind / duration_ms。
 */
export function replaceFile(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  updates: {
    filePath: string
    fileName: string
    fileSize: number
    width?: number
    height?: number
    hash?: string
    phash?: string
    kind?: AssetKind
    durationMs?: number
  }
): Photo | undefined {
  const existing = loadPhoto(id)
  if (!existing) return undefined
  const ts = now()
  // file_ext 一并维护（审查 P2-10）：替换可能改变扩展名，漏更会让格式筛选/
  // 排序键/016 部分索引对该行永久失真
  db.prepare(
    `UPDATE photo_photos SET
           file_path = ?, file_name = ?, file_size = ?, file_ext = ?,
           width = ?, height = ?, hash = ?, phash = ?,
           kind = ?, duration_ms = ?, thumb_status = 0, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
  ).run(
    updates.filePath,
    updates.fileName,
    updates.fileSize,
    extOfFileName(updates.fileName),
    updates.width ?? null,
    updates.height ?? null,
    updates.hash ?? null,
    updates.phash ?? null,
    updates.kind ?? existing.kind,
    updates.durationMs ?? null,
    ts,
    id
  )
  return loadPhoto(id)
}
