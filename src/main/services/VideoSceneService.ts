/**
 * D-15：视频镜头检测与关键帧。
 *
 * ffmpeg `select='gt(scene,0.3)',showinfo` 在解码时吐出每个切点的 pts_time；
 * 用切点把视频切成 [start,end) 区间，再为每个区间抽一张 320px 缩略图。
 * 结果落 photo_video_shots；重跑先清后写，删除素材时由 PhotoRepository 同事务清理。
 *
 * 边界：最多 24 个镜头（长视频/高速剪辑只取前 24 个切点），避免一次点开预览
 * 起几十个 ffmpeg；检测失败抛可读错误，不写半批数据。
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { database } from '../db/database'
import { photoRepository } from '../db/repos/PhotoRepository'
import { activeSubdir } from '../modules/libraryRegistry'
import { getFfmpegPath } from '../utils/ffmpeg'
import { probeMedia } from '../utils/ffmpegProbe'

const execFileAsync = promisify(execFile)
const MAX_SHOTS = 24
const MIN_GAP_MS = 800
const SCENE_THRESHOLD = 0.3

export interface VideoShot {
  idx: number
  startMs: number
  endMs: number
  /** data:image/jpeg;base64,...；抽帧失败时为空 */
  thumbDataUrl?: string
}

export interface SceneRange {
  startMs: number
  endMs: number
}

/** 从 ffmpeg showinfo 输出解析切点，补 0 与结尾，按最小间隔去抖 */
export function parseSceneRanges(
  output: string,
  durationMs: number,
  opts: { max?: number; minGapMs?: number } = {}
): SceneRange[] {
  const max = opts.max ?? MAX_SHOTS
  const minGap = opts.minGapMs ?? MIN_GAP_MS
  const times: number[] = [0]
  for (const m of output.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)) {
    const ms = Math.round(Number(m[1]) * 1000)
    if (!Number.isFinite(ms) || ms <= 0) continue
    if (durationMs > 0 && ms >= durationMs) continue
    if (ms - times[times.length - 1]! < minGap) continue
    times.push(ms)
    if (times.length >= max) break
  }
  const end = durationMs > 0 ? durationMs : times[times.length - 1]! + 1000
  return times.map((start, i) => ({
    startMs: start,
    endMs: i + 1 < times.length ? times[i + 1]! : end
  }))
}

function shotDir(photoId: string): string {
  return join(activeSubdir('thumbs'), 'video-shots', photoId)
}

function toDataUrl(path: string | null): string | undefined {
  if (!path || !existsSync(path)) return undefined
  try {
    return `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`
  } catch {
    return undefined
  }
}

export function getVideoShots(photoId: string): VideoShot[] {
  try {
    const rows = database.handle
      .prepare(
        `SELECT idx, start_ms, end_ms, thumb_path FROM photo_video_shots
         WHERE photo_id = ? ORDER BY idx ASC`
      )
      .all(photoId) as Array<{
      idx: number
      start_ms: number
      end_ms: number
      thumb_path: string | null
    }>
    return rows.map((r) => ({
      idx: r.idx,
      startMs: r.start_ms,
      endMs: r.end_ms,
      thumbDataUrl: toDataUrl(r.thumb_path)
    }))
  } catch {
    return []
  }
}

async function extractShotThumb(
  videoPath: string,
  outPath: string,
  atMs: number
): Promise<string | null> {
  try {
    await execFileAsync(
      getFfmpegPath(),
      [
        '-ss',
        (atMs / 1000).toFixed(3),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=320:-2',
        '-q:v',
        '4',
        '-y',
        outPath
      ],
      { timeout: 15000 }
    )
    return existsSync(outPath) ? outPath : null
  } catch {
    return null
  }
}

export async function detectVideoShots(photoId: string): Promise<VideoShot[]> {
  const photo = photoRepository.getPhotoById(photoId)
  if (!photo) throw new Error('素材不存在')
  if (photo.kind !== 'video') throw new Error('该素材不是视频')
  if (!existsSync(photo.filePath)) throw new Error('原文件不在磁盘上')

  const probe = await probeMedia(photo.filePath)
  const durationMs = probe.durationMs ?? 0

  let output = ''
  try {
    const r = await execFileAsync(
      getFfmpegPath(),
      [
        '-i',
        photo.filePath,
        '-vf',
        `select='gt(scene,${SCENE_THRESHOLD})',showinfo`,
        '-an',
        '-f',
        'null',
        '-'
      ],
      { timeout: 120000, maxBuffer: 20 * 1024 * 1024 }
    )
    output = `${r.stdout}\n${r.stderr}`
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string; message?: string }
    output = `${e.stdout ?? ''}\n${e.stderr ?? ''}`
    if (!/pts_time:/.test(output)) throw new Error(`镜头检测失败：${e.message ?? 'ffmpeg 无输出'}`)
  }

  const ranges = parseSceneRanges(output, durationMs)
  const dir = shotDir(photoId)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })

  const rows: Array<{ idx: number; startMs: number; endMs: number; thumb: string | null }> = []
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i]!
    const at = Math.min(range.startMs + 200, Math.max(range.startMs, range.endMs - 1))
    const out = join(dir, `${String(i).padStart(3, '0')}.jpg`)
    const thumb = await extractShotThumb(photo.filePath, out, at)
    rows.push({ idx: i, startMs: range.startMs, endMs: range.endMs, thumb })
  }

  const db = database.handle
  const write = db.transaction(() => {
    db.prepare(`DELETE FROM photo_video_shots WHERE photo_id = ?`).run(photoId)
    const stmt = db.prepare(
      `INSERT INTO photo_video_shots (photo_id, idx, start_ms, end_ms, thumb_path)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const r of rows) stmt.run(photoId, r.idx, r.startMs, r.endMs, r.thumb)
  })
  write()

  return rows.map((r) => ({
    idx: r.idx,
    startMs: r.startMs,
    endMs: r.endMs,
    thumbDataUrl: toDataUrl(r.thumb)
  }))
}
