/**
 * K-09 · 资源库迁移向导（库目录 → U 盘 / 移动硬盘）
 *
 * 只迁移「库自身」：SQLite 用 `VACUUM INTO` 做一致性快照，素材/缩略图/标注/裁切
 * 等目录逐文件拷贝；不碰 userData 里的 Electron 缓存。目标目录必须是空目录，
 * 迁移完成后注册成新库，由用户在向导里确认后再重启切换（不静默换库）。
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { database } from '../db/database'
import {
  createLibrary,
  dbPathOf,
  getActiveLibrary,
  unregisterLibrary,
  type LibraryEntry
} from '../modules/libraryRegistry'

const LIBRARY_SUBDIRS = [
  'images',
  'thumbs',
  'wallpaper',
  'bookmarks',
  'clips',
  'converted',
  'transcripts',
  'external-edits',
  'crops'
] as const

export interface MigrationProgress {
  phase: 'scan' | 'copy' | 'verify' | 'done'
  current: number
  total: number
  bytes: number
  totalBytes: number
  file?: string
}

export interface MigrationResult {
  ok: boolean
  entry?: LibraryEntry
  path?: string
  files: number
  bytes: number
  error?: string
}

interface FileRef {
  from: string
  rel: string
  size: number
}

async function collect(dir: string, relBase: string, out: FileRef[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const ent of entries) {
    const full = join(dir, ent.name)
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name
    if (ent.isSymbolicLink()) continue
    if (ent.isDirectory()) {
      await collect(full, rel, out)
      continue
    }
    if (!ent.isFile()) continue
    out.push({ from: full, rel, size: statSync(full).size })
  }
}

export async function migrateLibraryTo(
  parentDir: string,
  name: string,
  onProgress?: (p: MigrationProgress) => void
): Promise<MigrationResult> {
  const parent = parentDir.trim()
  if (!parent) return { ok: false, files: 0, bytes: 0, error: '未选择目标目录' }
  if (!existsSync(parent)) return { ok: false, files: 0, bytes: 0, error: '目标目录不存在' }

  const source = getActiveLibrary()
  const sourceRoot = source.path
  const resolved = join(parent, name.trim() || 'LeafLibrary')
  if (resolved === sourceRoot) {
    return { ok: false, files: 0, bytes: 0, error: '目标目录不能是当前库本身' }
  }
  if (existsSync(resolved) && readdirSync(resolved).length > 0) {
    return { ok: false, files: 0, bytes: 0, error: '目标目录已存在且不为空' }
  }

  // 先扫一遍算总量，进度条才有分母（大库扫描本身也走 scan 阶段）
  const files: FileRef[] = []
  let scanDone = 0
  for (const sub of LIBRARY_SUBDIRS) {
    const dir = join(sourceRoot, sub)
    if (existsSync(dir)) {
      await collect(dir, sub, files)
      scanDone++
      onProgress?.({
        phase: 'scan',
        current: scanDone,
        total: LIBRARY_SUBDIRS.length,
        bytes: files.reduce((n, f) => n + f.size, 0),
        totalBytes: 0
      })
    }
  }
  const totalBytes = files.reduce((n, f) => n + f.size, 0)

  let entry: LibraryEntry | null = null
  try {
    entry = createLibrary(name, parent).entry
    mkdirSync(entry.path, { recursive: true })
  } catch (err) {
    return {
      ok: false,
      files: 0,
      bytes: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
  if (!entry) return { ok: false, files: 0, bytes: 0, error: '无法创建目标资源库' }

  const targetRoot = entry.path
  let copied = 0
  let bytes = 0
  try {
    for (const file of files) {
      const dest = join(targetRoot, file.rel)
      await mkdir(join(dest, '..'), { recursive: true })
      await copyFile(file.from, dest)
      copied++
      bytes += file.size
      onProgress?.({
        phase: 'copy',
        current: copied,
        total: files.length,
        bytes,
        totalBytes,
        file: file.rel
      })
    }

    onProgress?.({
      phase: 'verify',
      current: files.length,
      total: files.length,
      bytes,
      totalBytes
    })

    // 一致性快照：不直接 copy 正在写入的 leaf.db / -wal
    const targetDb = dbPathOf(entry)
    database.handle.pragma('wal_checkpoint(FULL)')
    const existsBefore = existsSync(targetDb)
    if (!existsBefore) {
      database.handle.prepare('VACUUM INTO ?').run(targetDb)
    }
    if (!existsSync(targetDb)) throw new Error('数据库快照未生成')

    const check = new Database(targetDb, { readonly: true, fileMustExist: true })
    try {
      const rows = check.pragma('integrity_check') as Array<{ integrity_check: string }>
      if (rows[0]?.integrity_check !== 'ok') {
        throw new Error(`目标数据库完整性检查失败：${rows[0]?.integrity_check ?? 'unknown'}`)
      }
      const photos = check.prepare('SELECT COUNT(*) AS n FROM photo_photos').get() as { n: number }
      if (photos.n < 0) throw new Error('目标数据库读不到 photos 表')
    } finally {
      check.close()
    }

    onProgress?.({
      phase: 'done',
      current: files.length,
      total: files.length,
      bytes,
      totalBytes
    })
    return { ok: true, entry, path: targetRoot, files: copied, bytes }
  } catch (err) {
    // 只清掉本次新建的目标目录；进来前已确认它是空的
    try {
      unregisterLibrary(entry.id)
    } catch {
      /* 注册表回滚失败不掩盖原始错误 */
    }
    rmSync(targetRoot, { recursive: true, force: true })
    return {
      ok: false,
      files: copied,
      bytes,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
