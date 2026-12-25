/**
 * 评分 / 描述 / 批量更新（单事务 UPDATE ... WHERE id IN，替代逐张 IPC）。
 */
import type Database from 'better-sqlite3'
import { chunkIds, now } from '../repo'
import type { Photo } from './photoTypes'

type LoadPhoto = (id: string) => Photo | undefined

export function setRating(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  rating: number
): Photo | undefined {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)))
  db.prepare(
    `UPDATE photo_photos SET rating = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
  ).run(clamped, now(), id)
  return loadPhoto(id)
}

export function setDescription(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  description: string
): Photo | undefined {
  db.prepare(
    `UPDATE photo_photos SET description = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
  ).run(description, now(), id)
  return loadPhoto(id)
}

/** 批量更新（评分/描述/收藏等）：单事务一次 UPDATE ... WHERE id IN，替代逐张 IPC */
export function updatePhotos(
  db: Database.Database,
  loadPhotosByIds: (ids: string[]) => Photo[],
  ids: string[],
  updates: Partial<Pick<Photo, 'rating' | 'description' | 'isFavorite' | 'lastViewedAt'>>
): Photo[] {
  if (ids.length === 0) return []
  const ts = now()
  const sets: string[] = ['updated_at = ?']
  const args: unknown[] = [ts]
  if (updates.rating !== undefined) {
    sets.push('rating = ?')
    args.push(Math.max(0, Math.min(5, Math.round(updates.rating))))
  }
  if (updates.description !== undefined) {
    sets.push('description = ?')
    args.push(updates.description)
  }
  if (updates.isFavorite !== undefined) {
    sets.push('is_favorite = ?')
    args.push(updates.isFavorite ? 1 : 0)
  }
  if (updates.lastViewedAt !== undefined) {
    sets.push('last_viewed_at = ?')
    args.push(updates.lastViewedAt)
  }
  const sqlBase = `UPDATE photo_photos SET ${sets.join(', ')} WHERE id IN (`
  db.transaction(() => {
    // id 分块：一条 UPDATE 绑定几万个 id 会超 SQLite 参数上限
    for (const chunk of chunkIds(ids)) {
      const placeholders = chunk.map(() => '?').join(',')
      db.prepare(`${sqlBase}${placeholders}) AND deleted_at IS NULL`).run(...args, ...chunk)
    }
  })()
  // 回读更新后的照片（保持入参顺序）；标签不在此次批量范围故直接复用
  const byId = new Map(loadPhotosByIds(ids).map((p) => [p.id, p]))
  return ids.map((id) => byId.get(id)).filter((p): p is Photo => !!p)
}
