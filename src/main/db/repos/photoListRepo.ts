/**
 * 日期分组、侧栏入口（未分类 / 最近添加 / 最近查看 / 计数）与查看时间写入。
 * 只读查询经 getBase/getAll/loadPhotos 回调注入，由 PhotoRepository 转发。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import { PHOTO_SELECT, type Photo, type PhotoRow } from './photoTypes'

type LoadPhotos = (rows: PhotoRow[]) => Photo[]

/** 按 dateSection 分组 */
export function getPhotosByDateSection(getAll: () => Photo[]): Map<string, Photo[]> {
  const photos = getAll()
  const map = new Map<string, Photo[]>()
  for (const p of photos) {
    const section = p.dateSection
    if (!map.has(section)) map.set(section, [])
    map.get(section)!.push(p)
  }
  for (const list of map.values()) {
    list.sort((a, b) => b.createdAt - a.createdAt)
  }
  return map
}

export function getDateSections(db: Database.Database): string[] {
  // 本地时区分桶（审查 P3-7）：与 dateSectionOf 的分组语义一致，
  // UTC 分桶会让 UTC+8 用户在本地午夜前后的素材挂错日期组
  const rows = db
    .prepare(
      `SELECT DISTINCT date(datetime(taken_at / 1000, 'unixepoch', 'localtime')) AS section
         FROM photo_photos WHERE deleted_at IS NULL`
    )
    .all() as Array<{ section: string | null }>
  return rows
    .map((r) => r.section)
    .filter((s): s is string => s !== null)
    .sort((a, b) => b.localeCompare(a))
}

/**
 * 未分类：不在任何文件夹里的素材（§3 L4 / §2.B 固定入口；D-027 起与 Eagle 同语义，
 * 不再排除手动相册——相册已撤销）。
 */
export function getUnsortedPhotos(db: Database.Database, loadPhotos: LoadPhotos): Photo[] {
  const rows = db
    .prepare(
      `${PHOTO_SELECT} WHERE deleted_at IS NULL AND folder_id IS NULL
         ORDER BY imported_at DESC`
    )
    .all() as PhotoRow[]
  return loadPhotos(rows)
}

/** 最近添加（按 imported_at DESC） */
export function getRecentPhotos(
  db: Database.Database,
  loadPhotos: LoadPhotos,
  limit = 200
): Photo[] {
  // limit 钳制（审查 P3-20）：负数在 SQLite LIMIT 语义下等于无限制
  const n = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000)
  const rows = db
    .prepare(`${PHOTO_SELECT} WHERE deleted_at IS NULL ORDER BY imported_at DESC LIMIT ?`)
    .all(n) as PhotoRow[]
  return loadPhotos(rows)
}

/** 最近查看（按 last_viewed_at DESC，仅已记录的） */
export function getRecentViewedPhotos(
  db: Database.Database,
  loadPhotos: LoadPhotos,
  limit = 200
): Photo[] {
  // limit 钳制同 getRecentPhotos：渲染层可传，负数在 SQLite 语义下等于无限制
  const n = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000)
  const rows = db
    .prepare(
      `${PHOTO_SELECT} WHERE deleted_at IS NULL AND last_viewed_at IS NOT NULL ORDER BY last_viewed_at DESC LIMIT ?`
    )
    .all(n) as PhotoRow[]
  return loadPhotos(rows)
}

/**
 * 侧栏固定项计数（全部 / 未标签 / 最近查看）。
 * 单条聚合 SQL；未标签口径与 buildSmartAlbumWhere 的 untaggedOnly 一致。
 */
export function sidebarCounts(db: Database.Database): {
  all: number
  untagged: number
  recentViewed: number
} {
  // 别名不能用 all —— 它是 SQLite 关键字（`AS all` 直接 syntax error）
  const r = db
    .prepare(
      `SELECT
           (SELECT COUNT(*) FROM photo_photos WHERE deleted_at IS NULL) AS all_n,
           (SELECT COUNT(*) FROM photo_photos
              WHERE deleted_at IS NULL AND last_viewed_at IS NOT NULL) AS viewed_n,
           (SELECT COUNT(*) FROM photo_photos p WHERE p.deleted_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM photo_tags pt JOIN tag_tags tt ON tt.id = pt.tag_id
                 WHERE pt.photo_id = p.id AND tt.deleted_at IS NULL)) AS untagged_n`
    )
    .get() as { all_n: number; viewed_n: number; untagged_n: number }
  return { all: r.all_n, untagged: r.untagged_n, recentViewed: r.viewed_n }
}

/** 标记查看（打开素材/视图时调用，驱动「最近查看」入口） */
export function setLastViewed(db: Database.Database, id: string): void {
  db.prepare(
    `UPDATE photo_photos SET last_viewed_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`
  ).run(now(), now(), id)
}

export function getPhotoCount(db: Database.Database): number {
  const r = db.prepare(`SELECT COUNT(*) AS n FROM photo_photos WHERE deleted_at IS NULL`).get() as {
    n: number
  }
  return r.n
}
