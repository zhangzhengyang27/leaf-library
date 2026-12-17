/**
 * 分析阶段持久化：OCR、文档正文、分析阶段状态、处理管线回填与缩略图状态。
 * 所有函数以 db 为参数；需要回读 Photo 的路径经 loadPhoto 回调注入。
 */
import type Database from 'better-sqlite3'
import { now } from '../repo'
import { DOC_TEXT_QUERY_EXTENSIONS } from '@shared/assetTypes'
import {
  parseAnalysisStatus,
  type AnalysisStage,
  type AnalysisStageStatus,
  type AnalysisState
} from '@shared/analysis'
import { hueBucketOf } from '../../../shared/colorHue'
import { PHOTO_SELECT, type Photo, type PhotoProcessingResult, type PhotoRow } from './photoTypes'

type LoadPhoto = (id: string) => Photo | undefined
/** F12/D-12：保存 OCR 结果与置信度（null=清除回待识别；''=已识别但无文字） */
export function updateOcrText(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  text: string | null,
  confidence?: number | null
): Photo | undefined {
  const conf =
    text !== null && typeof confidence === 'number' && Number.isFinite(confidence)
      ? Math.max(0, Math.min(100, Math.round(confidence)))
      : null
  db.prepare(
    `UPDATE photo_photos SET ocr_text = ?, ocr_confidence = ?, updated_at = ? WHERE id = ?`
  ).run(text === null ? null : text, conf, now(), id)
  return loadPhoto(id)
}

/** F12：待识别清单（图片、缩略图就绪、未识别），批上限 limit */
export function listOcrPending(
  db: Database.Database,
  limit = 500
): Array<{ id: string; filePath: string }> {
  return db
    .prepare(
      `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND kind = 'image' AND thumb_status = 1 AND ocr_text IS NULL
         LIMIT ?`
    )
    .all(limit) as Array<{ id: string; filePath: string }>
}

/** 待 OCR 的图片数：SQL 判 `ocr_text IS NULL`。
 *  别用映射后的 Photo.ocrText 数——空串（识别过但没文字）在映射层被丢成 undefined，
 *  会把已完成的素材算成待识别，进度条永远差一截。 */
export function countOcrPending(db: Database.Database): number {
  const r = db
    .prepare(
      `SELECT COUNT(*) AS n FROM photo_photos
         WHERE deleted_at IS NULL AND kind = 'image' AND thumb_status = 1 AND ocr_text IS NULL`
    )
    .get() as { n: number }
  return r.n
}

/**
 * E-10：写单个分析阶段状态。JSON 列整体重写，阶段数固定为 5，成本可忽略；
 * error 只在 failed 时保留，避免成功后残留旧错误误导用户。
 */
export function setAnalysisStage(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  stage: AnalysisStage,
  state: AnalysisState,
  error?: string | null
): Photo | undefined {
  const row = db.prepare(`SELECT analysis_status FROM photo_photos WHERE id = ?`).get(id) as
    { analysis_status?: string | null } | undefined
  if (!row) return undefined
  const map = parseAnalysisStatus(row.analysis_status)
  const status: AnalysisStageStatus = {
    state,
    at: now(),
    ...(state === 'failed' && error ? { error: String(error).slice(0, 500) } : {})
  }
  map[stage] = status
  db.prepare(`UPDATE photo_photos SET analysis_status = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(map),
    now(),
    id
  )
  return loadPhoto(id)
}

/** E-10：库体检用——列出所有含 failed 阶段的素材（扁平到阶段级） */
export function listAnalysisFailed(
  db: Database.Database,
  limit = 200
): Array<{
  photoId: string
  fileName: string
  filePath: string
  stage: AnalysisStage
  error: string
  at: number
}> {
  const rows = db
    .prepare(
      `SELECT id, file_name, file_path, analysis_status FROM photo_photos
        WHERE deleted_at IS NULL AND analysis_status LIKE '%"state":"failed"%'
        LIMIT ?`
    )
    .all(limit) as Array<{
    id: string
    file_name: string
    file_path: string
    analysis_status: string | null
  }>
  const out: Array<{
    photoId: string
    fileName: string
    filePath: string
    stage: AnalysisStage
    error: string
    at: number
  }> = []
  for (const row of rows) {
    const map = parseAnalysisStatus(row.analysis_status)
    for (const stage of Object.keys(map) as AnalysisStage[]) {
      const s = map[stage]
      if (s?.state !== 'failed') continue
      out.push({
        photoId: row.id,
        fileName: row.file_name,
        filePath: row.file_path,
        stage,
        error: s.error ?? '未知错误',
        at: s.at
      })
    }
  }
  return out
}

/** 保存文档正文抽取结果（null=清除回待抽取；''=抽过但无正文/不可恢复的失败） */
export function updateDocText(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  text: string | null
): Photo | undefined {
  db.prepare(`UPDATE photo_photos SET doc_text = ?, updated_at = ? WHERE id = ?`).run(
    text,
    now(),
    id
  )
  return loadPhoto(id)
}

/**
 * 待抽取正文清单：按 file_ext 命中 DOC_TEXT_QUERY_EXTENSIONS。
 * 这份比 isDocTextFile 宽（含全部代码扩展名）：SQL 表达不了"排除 d.ts/min 产物"，
 * 那些行由 DocTextService 逐条判掉并落 ''，不会留在清单里空转。
 * 用扩展名而不是 kind 过滤——pdf 归 image、docx 归 file，kind 在这条链路上无意义。
 */
export function listDocTextPending(
  db: Database.Database,
  limit = 200
): Array<{ id: string; filePath: string }> {
  const exts = DOC_TEXT_QUERY_EXTENSIONS
  const placeholders = exts.map(() => `?`).join(',')
  return db
    .prepare(
      `SELECT id, file_path FROM photo_photos
         WHERE deleted_at IS NULL AND doc_text IS NULL AND file_ext IN (${placeholders})
         LIMIT ?`
    )
    .all(...exts, limit) as Array<{ id: string; filePath: string }>
}

/** 待抽取正文的总数（设置页展示用，避免把整表读进内存） */
export function countDocTextPending(db: Database.Database): number {
  const exts = DOC_TEXT_QUERY_EXTENSIONS
  const placeholders = exts.map(() => `?`).join(',')
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM photo_photos
         WHERE deleted_at IS NULL AND doc_text IS NULL AND file_ext IN (${placeholders})`
    )
    .get(...exts) as { n: number }
  return row.n
}

/** 回填 EXIF/缩略图/哈希/主色，并置 thumb_status = done */
export function updateProcessingResult(
  db: Database.Database,
  id: string,
  result: PhotoProcessingResult
): void {
  db.prepare(
    `UPDATE photo_photos SET
           taken_at = COALESCE(?, taken_at),
           width = COALESCE(?, width),
           height = COALESCE(?, height),
           duration_ms = ?,
           fps = COALESCE(?, fps),
           waveform = COALESCE(?, waveform),
           bpm = COALESCE(?, bpm),
           hash = COALESCE(?, hash),
           phash = ?,
           color_dominant = ?,
           color_hue = ?,
           palette = ?,
           camera_model = COALESCE(?, camera_model),
           lens_model = COALESCE(?, lens_model),
           iso = COALESCE(?, iso),
           aperture = COALESCE(?, aperture),
           shutter = COALESCE(?, shutter),
           focal_length = COALESCE(?, focal_length),
           latitude = COALESCE(?, latitude),
           longitude = COALESCE(?, longitude),
           thumb_status = 1,
           updated_at = ?
         WHERE id = ?`
  ).run(
    result.takenAt ?? null,
    result.width ?? null,
    result.height ?? null,
    result.durationMs ?? null,
    result.fps ?? null,
    // 峰值是 Uint8Array，better-sqlite3 直接当 BLOB 绑定
    result.waveform ?? null,
    result.bpm ?? null,
    result.hash ?? null,
    result.phash ?? null,
    result.colorDominant ?? null,
    result.colorDominant ? hueBucketOf(result.colorDominant) : null,
    result.palette ? JSON.stringify(result.palette) : null,
    result.cameraModel ?? null,
    result.lensModel ?? null,
    result.iso ?? null,
    result.aperture ?? null,
    result.shutter ?? null,
    result.focalLength ?? null,
    result.latitude ?? null,
    result.longitude ?? null,
    now(),
    id
  )
}

/**
 * 就地编辑后回写"文件事实"：尺寸与大小。
 *
 * 为什么不能等处理管线来填：图片分支的 updateProcessingResult 压根不传 width/height
 * （只有 video/pdf 传），而那条 SQL 又是 `width = COALESCE(?, width)`——
 * 于是转一次 90°，文件已经是竖的、库里还记着横的，颜色/尺寸筛选与壁纸适配全按旧值算。
 * 单靠"重新入队"补不回来，必须由改文件的人当场写。
 */
export function updateFileFacts(
  db: Database.Database,
  id: string,
  facts: { size: number; width: number | null; height: number | null }
): void {
  db.prepare(
    `UPDATE photo_photos SET file_size = ?, width = ?, height = ?, updated_at = ? WHERE id = ?`
  ).run(facts.size, facts.width, facts.height, now(), id)
}

export function setThumbStatus(
  db: Database.Database,
  loadPhoto: LoadPhoto,
  id: string,
  status: 0 | 1 | 2,
  error?: string | null
): void {
  db.prepare(`UPDATE photo_photos SET thumb_status = ?, thumb_error = ? WHERE id = ?`).run(
    status,
    status === 2 ? (error ?? null) : null,
    id
  )
  // E-10：thumb_status 是既有热路径字段，分析面板从它派生同一份状态，避免两套真相
  setAnalysisStage(
    db,
    loadPhoto,
    id,
    'thumb',
    status === 1 ? 'done' : status === 2 ? 'failed' : 'pending',
    status === 2 ? (error ?? '缩略图生成失败') : undefined
  )
}

/**
 * 待处理的图片（按导入时间正序，旧图优先）。
 * statusOnly=false（默认）只取 0=未处理；启动恢复用，避免永久失败的图每次启动反复重试。
 * statusOnly=true 额外包含 2=失败（手动「重新处理」场景）。
 */
export function getProcessingPending(
  db: Database.Database,
  loadPhotos: (rows: PhotoRow[]) => Photo[],
  limit?: number,
  statusOnly = false
): Photo[] {
  const cond = statusOnly ? 'thumb_status != 1' : 'thumb_status = 0'
  const sql = `${PHOTO_SELECT} WHERE deleted_at IS NULL AND ${cond} ORDER BY imported_at ASC${limit ? ' LIMIT ?' : ''}`
  const rows = (limit ? db.prepare(sql).all(limit) : db.prepare(sql).all()) as PhotoRow[]
  return loadPhotos(rows)
}
