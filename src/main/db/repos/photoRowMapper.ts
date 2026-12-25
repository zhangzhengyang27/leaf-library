/**
 * photo_photos 行 → Photo 领域对象的映射、标签解析与单条查询。
 * 从 PhotoRepository 拆出，供仓储本体与各抽取模块共用。
 */
import type Database from 'better-sqlite3'
import { chunkIds } from '../repo'
import { PHOTO_SELECT, type Photo, type PhotoRow } from './photoTypes'
import { parseAnalysisStatus } from '@shared/analysis'
import type { AssetKind } from '@shared/assetTypes'
export function fromRow(row: PhotoRow, tags: string[]): Photo {
  const p: Photo = {
    id: row.id,
    filePath: row.file_path,
    fileName: row.file_name,
    fileSize: row.file_size,
    createdAt: row.taken_at ?? row.updated_at,
    importedAt: row.imported_at,
    modifiedAt: row.updated_at,
    tags,
    isFavorite: row.is_favorite === 1,
    dateSection: dateSectionOf(row.taken_at ?? row.updated_at),
    rating: row.rating ?? 0,
    source: row.source ?? 'manual',
    thumbStatus: row.thumb_status ?? 0,
    thumbError: row.thumb_error ?? null,
    kind: (row.kind as AssetKind) ?? 'image'
  }
  if (row.duration_ms !== null) p.durationMs = row.duration_ms
  if (row.fps !== null && row.fps !== undefined) p.fps = row.fps
  if (typeof row.bpm === 'number' && row.bpm > 0) p.bpm = row.bpm
  if (row.folder_id !== null) p.folderId = row.folder_id
  if (row.fs_created_at !== null && row.fs_created_at > 0) p.fsCreatedAt = row.fs_created_at
  if (row.fs_modified_at !== null && row.fs_modified_at > 0) p.fsModifiedAt = row.fs_modified_at
  if (row.pinned_at !== null && row.pinned_at > 0) p.pinnedAt = row.pinned_at
  if (row.source_url !== null && row.source_url !== undefined) p.sourceUrl = row.source_url
  if (row.taken_at !== null) p.takenAt = row.taken_at
  if (row.width !== null) p.width = row.width
  if (row.height !== null) p.height = row.height
  if (row.description !== null) p.description = row.description
  if (row.hash !== null) p.hash = row.hash
  if (row.phash !== null) p.phash = row.phash
  if (row.color_dominant !== null) p.colorDominant = row.color_dominant
  if (row.palette) {
    try {
      const parsed: unknown = JSON.parse(row.palette)
      if (Array.isArray(parsed))
        p.palette = parsed.filter((c): c is string => typeof c === 'string')
    } catch {
      /* 损坏的 palette 数据按缺失处理 */
    }
  }
  if (row.camera_model !== null) p.cameraModel = row.camera_model
  if (row.lens_model !== null) p.lensModel = row.lens_model
  if (row.iso !== null) p.iso = row.iso
  if (row.aperture !== null) p.aperture = row.aperture
  if (row.shutter !== null) p.shutter = row.shutter
  if (row.focal_length !== null) p.focalLength = row.focal_length
  if (row.latitude !== null) p.latitude = row.latitude
  if (row.longitude !== null) p.longitude = row.longitude
  if (row.last_viewed_at !== null && row.last_viewed_at !== undefined)
    p.lastViewedAt = row.last_viewed_at
  if (row.source_path) p.sourcePath = row.source_path
  if (row.missing_at !== null && row.missing_at !== undefined && row.missing_at > 0)
    p.missingAt = row.missing_at
  if (row.ocr_text) p.ocrText = row.ocr_text
  if (row.ocr_confidence !== null && row.ocr_confidence !== undefined)
    p.ocrConfidence = row.ocr_confidence
  if (row.doc_text) p.docText = row.doc_text
  const analysis = parseAnalysisStatus(row.analysis_status)
  if (Object.keys(analysis).length > 0) p.analysis = analysis
  return p
}

export function getTagsForPhoto(db: Database.Database, photoId: string): string[] {
  const rows = db
    .prepare(
      `SELECT tt.name AS name
         FROM photo_tags pt
         JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
         WHERE pt.photo_id = ?
         ORDER BY tt.name COLLATE NOCASE`
    )
    .all(photoId) as Array<{ name: string }>
  return rows.map((r) => r.name)
}

export function getTagsForIds(db: Database.Database, ids: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>()
  if (ids.length === 0) return map
  for (const chunk of chunkIds(ids)) {
    const placeholders = chunk.map(() => '?').join(',')
    const rows = db
      .prepare(
        `SELECT pt.photo_id AS id, tt.name AS name
           FROM photo_tags pt
           JOIN tag_tags tt ON tt.id = pt.tag_id AND tt.deleted_at IS NULL
           WHERE pt.photo_id IN (${placeholders})
           ORDER BY tt.name COLLATE NOCASE`
      )
      .all(...chunk) as Array<{ id: string; name: string }>
    for (const r of rows) {
      const arr = map.get(r.id)
      if (arr) arr.push(r.name)
      else map.set(r.id, [r.name])
    }
  }
  return map
}

export function loadPhotos(db: Database.Database, rows: PhotoRow[]): Photo[] {
  const tagMap = getTagsForIds(
    db,
    rows.map((r) => r.id)
  )
  return rows.map((r) => fromRow(r, tagMap.get(r.id) ?? []))
}

/** 按 id 取单条（未删除），标签单独一次查询；getPhotoById 与抽取模块共用 */
export function getPhotoByIdFromDb(db: Database.Database, id: string): Photo | undefined {
  const rows = db
    .prepare(`${PHOTO_SELECT} WHERE id = ? AND deleted_at IS NULL`)
    .all(id) as PhotoRow[]
  return rows.length ? fromRow(rows[0], getTagsForPhoto(db, rows[0].id)) : undefined
}

export function basename(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return idx >= 0 ? p.slice(idx + 1) : p
}

export function dateSectionOf(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
