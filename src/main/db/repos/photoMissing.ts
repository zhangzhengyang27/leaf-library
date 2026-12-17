import { basename } from 'path'
import type Database from 'better-sqlite3'
import { now } from '../repo'
import { extOfFileName } from '../../../shared/colorHue'
import type { Photo } from './photoTypes'

export function listAllForStorageScanQuery(
  db: Database.Database
): Array<{ id: string; filePath: string; missingAt: number | null }> {
  const rows = db
    .prepare(`SELECT id, file_path, missing_at FROM photo_photos WHERE deleted_at IS NULL`)
    .all() as Array<{ id: string; file_path: string; missing_at: number | null }>
  return rows.map((r) => ({ id: r.id, filePath: r.file_path, missingAt: r.missing_at ?? null }))
}

export function setMissingFlag(db: Database.Database, id: string, missingAt: number | null): void {
  db.prepare(`UPDATE photo_photos SET missing_at = ? WHERE id = ?`).run(missingAt, id)
}

export function relinkPhotoQuery(
  db: Database.Database,
  getPhotoById: (id: string) => Photo | undefined,
  id: string,
  newPath: string,
  sourcePath?: string
): Photo | undefined {
  const existing = getPhotoById(id)
  if (!existing) return undefined
  db.prepare(
    `UPDATE photo_photos SET file_path = ?, file_name = ?, file_ext = ?, missing_at = NULL,
       source_path = COALESCE(?, source_path), updated_at = ? WHERE id = ?`
  ).run(newPath, basename(newPath), extOfFileName(basename(newPath)), sourcePath ?? null, now(), id)
  return getPhotoById(id)
}

export function listMissingQuery(db: Database.Database): Array<{ id: string; filePath: string }> {
  const rows = db
    .prepare(
      `SELECT id, file_path FROM photo_photos WHERE deleted_at IS NULL AND missing_at IS NOT NULL`
    )
    .all() as Array<{ id: string; file_path: string }>
  return rows.map((r) => ({ id: r.id, filePath: r.file_path }))
}

export function listMissingDetailsQuery(db: Database.Database): Array<{
  id: string
  fileName: string
  fileSize: number | null
  hash: string | null
}> {
  const rows = db
    .prepare(
      `SELECT id, file_name, file_size, hash FROM photo_photos
       WHERE deleted_at IS NULL AND missing_at IS NOT NULL`
    )
    .all() as Array<{
    id: string
    file_name: string
    file_size: number | null
    hash: string | null
  }>
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    fileSize: r.file_size,
    hash: r.hash
  }))
}

export function listMissingIdsQuery(db: Database.Database): string[] {
  const rows = db
    .prepare(`SELECT id FROM photo_photos WHERE deleted_at IS NULL AND missing_at IS NOT NULL`)
    .all() as Array<{ id: string }>
  return rows.map((r) => r.id)
}

export function relinkBatchQuery(
  db: Database.Database,
  batch: Array<{ id: string; newPath: string }>
): number {
  const stmt = db.prepare(
    `UPDATE photo_photos SET file_path = ?, file_name = ?, file_ext = ?, missing_at = NULL, updated_at = ? WHERE id = ?`
  )
  const tx = db.transaction(() => {
    for (const it of batch)
      stmt.run(it.newPath, basename(it.newPath), extOfFileName(basename(it.newPath)), now(), it.id)
  })
  tx()
  return batch.length
}

export function updateMigrationBatchQuery(
  db: Database.Database,
  batch: Array<{ id: string; filePath: string; fileName: string; sourcePath: string }>
): void {
  const stmt = db.prepare(
    `UPDATE photo_photos
     SET file_path = ?, file_name = ?, source_path = ?, updated_at = ? WHERE id = ?`
  )
  const tx = db.transaction(() => {
    for (const it of batch) stmt.run(it.filePath, it.fileName, it.sourcePath, now(), it.id)
  })
  tx()
}
