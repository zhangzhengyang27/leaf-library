/**
 * 存量回填与音频事实查询：文件系统时间/大小、宽高、主色板、帧率。
 * 全部为围绕 db 的纯 SQL/stat 操作，由 PhotoRepository 转发。
 */
import { statSync } from 'fs'
import type Database from 'better-sqlite3'
import { hueBucketOf } from '../../../shared/colorHue'
/**
 * 回填一批缺失的文件系统时间（003，启动空闲时分批跑）。
 * 文件已不可达的行写 0 占位，避免每次启动重复扫描。返回本批处理数。
 */
export function backfillFileDates(db: Database.Database, batchSize = 200): number {
  const rows = db
    .prepare(`SELECT id, file_path FROM photo_photos WHERE fs_created_at IS NULL LIMIT ?`)
    .all(batchSize) as Array<{ id: string; file_path: string }>
  if (rows.length === 0) return 0

  const update = db.prepare(
    `UPDATE photo_photos SET fs_created_at = ?, fs_modified_at = ? WHERE id = ?`
  )
  const tx = db.transaction((batch: Array<{ id: string; file_path: string }>): void => {
    for (const r of batch) {
      try {
        const st = statSync(r.file_path)
        update.run(
          Math.round(st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs),
          Math.round(st.mtimeMs),
          r.id
        )
      } catch {
        update.run(0, 0, r.id)
      }
    }
  })
  tx(rows)
  return rows.length
}

/**
 * 回填一批缺失的文件大小（十五轮 A1，存量行为 0 的行，启动空闲时分批跑）。
 * 文件已不可达的行写 -1 占位（避免每次启动重复扫描；展示层按 <=0 视为未知）。
 * 返回本批处理数。
 */
export function backfillFileSizes(db: Database.Database, batchSize = 200): number {
  const rows = db
    .prepare(`SELECT id, file_path FROM photo_photos WHERE file_size = 0 LIMIT ?`)
    .all(batchSize) as Array<{ id: string; file_path: string }>
  if (rows.length === 0) return 0

  const update = db.prepare(`UPDATE photo_photos SET file_size = ? WHERE id = ?`)
  const tx = db.transaction((batch: Array<{ id: string; file_path: string }>): void => {
    for (const r of batch) {
      try {
        update.run(statSync(r.file_path).size, r.id)
      } catch {
        update.run(-1, r.id)
      }
    }
  })
  tx(rows)
  return rows.length
}

/** 十五轮 A2：取一批「处理已完成但宽高缺失」的图片行（供 AssetProcessingService 兜底补尺寸） */
export function getDimensionBackfillPending(
  db: Database.Database,
  limit = 100
): Array<{ id: string; file_path: string }> {
  return db
    .prepare(
      `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND kind = 'image'
           AND (width IS NULL OR height IS NULL) LIMIT ?`
    )
    .all(limit) as Array<{ id: string; file_path: string }>
}

/** 十五轮 A2：写入回填的宽高（仅当行内仍为空，避免覆盖并行处理结果） */
export function updateBackfilledDimensions(
  db: Database.Database,
  id: string,
  width: number,
  height: number
): void {
  db.prepare(
    `UPDATE photo_photos SET width = COALESCE(width, ?), height = COALESCE(height, ?)
         WHERE id = ?`
  ).run(width, height, id)
}

/** 十五轮批6：取一批「处理已完成但无主色板」的行（旧数据补 5 色板） */
export function getPaletteBackfillPending(
  db: Database.Database,
  limit = 100
): Array<{ id: string }> {
  return db
    .prepare(
      `SELECT id FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND palette IS NULL LIMIT ?`
    )
    .all(limit) as Array<{ id: string }>
}

/** 十五轮批6：写入回填的主色板（JSON 数组） */
export function updateBackfilledPalette(
  db: Database.Database,
  id: string,
  palette: string[]
): void {
  db.prepare(`UPDATE photo_photos SET palette = ?, color_hue = ? WHERE id = ?`).run(
    JSON.stringify(palette),
    palette.length > 0 ? hueBucketOf(palette[0]) : null,
    id
  )
}

/**
 * 022：取一批「已处理完但没有实测帧率」的视频（旧数据在 fps 列之前入库）。
 * 只认 thumb_status=1：待处理的行会由管线自己探，两边同时跑是白付一次 ffmpeg。
 */
export function getFpsBackfillPending(
  db: Database.Database,
  limit = 100
): Array<{ id: string; file_path: string }> {
  return db
    .prepare(
      `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND thumb_status = 1 AND kind = 'video'
           AND fps IS NULL LIMIT ?`
    )
    .all(limit) as Array<{ id: string; file_path: string }>
}

/** 音频事实（peaks/duration/bpm）：400 B 一条，不随列表下发，在打开音频预览时按 id 取一次 */
export function getAudioFacts(
  db: Database.Database,
  id: string
): { waveform: Uint8Array | null; bpm: number | null; durationMs: number | null } | null {
  const row = db
    .prepare(
      `SELECT waveform, bpm, duration_ms FROM photo_photos WHERE id = ? AND deleted_at IS NULL`
    )
    .get(id) as
    { waveform: Uint8Array | null; bpm: number | null; duration_ms: number | null } | undefined
  if (!row) return null
  return {
    waveform: row.waveform ?? null,
    bpm: row.bpm ?? null,
    durationMs: row.duration_ms ?? null
  }
}

/** 022：写入回填的帧率（仅当行内仍为空，避免覆盖并行处理结果） */
export function updateBackfilledFps(db: Database.Database, id: string, fps: number): void {
  db.prepare(`UPDATE photo_photos SET fps = COALESCE(fps, ?) WHERE id = ?`).run(fps, id)
}
