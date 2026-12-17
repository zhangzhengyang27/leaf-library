/**
 * K-09 · 资源库迁移向导（库目录 → U 盘 / 移动硬盘）
 *
 * 只迁移「库自身」：SQLite 用 `VACUUM INTO` 做一致性快照，素材/缩略图/标注/裁切
 * 等目录逐文件拷贝；不碰 userData 里的 Electron 缓存。目标目录必须是空目录，
 * 迁移完成后注册成新库，由用户在向导里确认后再重启切换（不静默换库）。
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { isStrictlyInside } from '../utils/pathContainment'
import { throttleProgress } from '../utils/progressThrottle'
import Database from 'better-sqlite3'
import { database } from '../db/database'
import {
  createLibrary,
  dbPathOf,
  getActiveLibrary,
  libraryDirFor,
  unregisterLibrary,
  type LibraryEntry
} from '../modules/libraryRegistry'

const LIBRARY_SUBDIRS = [
  'images',
  // 截图走独立的 screenshots/ 目录，不在 images 下；漏了它会让迁移后的库出现断链
  'screenshots',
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

/** 收集目录下所有普通文件，返回本次累计字节数（进度分母不必每次全量 reduce） */
async function collect(dir: string, relBase: string, out: FileRef[]): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true })
  let bytes = 0
  for (const ent of entries) {
    const full = join(dir, ent.name)
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name
    if (ent.isSymbolicLink()) continue
    if (ent.isDirectory()) {
      bytes += await collect(full, rel, out)
      continue
    }
    if (!ent.isFile()) continue
    const size = statSync(full).size
    out.push({ from: full, rel, size })
    bytes += size
  }
  return bytes
}

/** Windows 路径大小写不敏感；迁移前不能把同一个库当成两个目录。 */
function samePath(a: string, b: string): boolean {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

/** 清理本次迁移目标：原本不存在的目录整个删；原本是空目录则只删我们写进去的内容。 */
function removeTargetContents(targetRoot: string, existedBefore: boolean): void {
  if (!existsSync(targetRoot)) return
  try {
    if (!existedBefore) {
      rmSync(targetRoot, { recursive: true, force: true })
      return
    }
    for (const child of readdirSync(targetRoot)) {
      rmSync(join(targetRoot, child), { recursive: true, force: true })
    }
  } catch {
    /* 清理失败不掩盖迁移原始错误；下次启动的孤儿扫描会兜底 */
  }
}

/**
 * 目标 DB 里的 file_path 仍是源库绝对路径；不改写的话，迁移后的库只是「DB 指向旧库」，
 * 源库一拔就全断。这里按相对结构映射到目标根，跨库/越界素材直接拒绝。
 */
function rewriteReferencedFiles(targetDb: string, sourceRoot: string, targetRoot: string): void {
  const db = new Database(targetDb)
  try {
    const rows = db.prepare('SELECT id, file_path FROM photo_photos').all() as Array<{
      id: string
      file_path: string
    }>
    const update = db.prepare('UPDATE photo_photos SET file_path = ? WHERE id = ?')
    db.transaction((): void => {
      for (const row of rows) {
        const sourceFile = isAbsolute(row.file_path)
          ? row.file_path
          : join(sourceRoot, row.file_path)
        const rel = relative(sourceRoot, sourceFile)
        if (!isStrictlyInside(sourceFile, sourceRoot)) {
          throw new Error(`素材不在当前库目录内，无法迁移：${row.file_path}`)
        }
        update.run(join(targetRoot, rel), row.id)
      }
    })()
  } finally {
    db.close()
  }
}

/**
 * 目标 DB 里记录的素材必须真的在目标目录，否则迁移成功但库里全是破图。
 */
function verifyReferencedFiles(targetDb: string, targetRoot: string): void {
  const check = new Database(targetDb, { readonly: true, fileMustExist: true })
  try {
    const rows = check.prepare('SELECT file_path FROM photo_photos').all() as Array<{
      file_path: string
    }>
    for (const row of rows) {
      const targetFile = isAbsolute(row.file_path) ? row.file_path : join(targetRoot, row.file_path)
      const rel = relative(targetRoot, targetFile)
      if (!isStrictlyInside(targetFile, targetRoot)) {
        throw new Error(`目标库素材路径越界：${row.file_path}`)
      }
      if (!existsSync(targetFile)) {
        throw new Error(`目标库缺少素材文件：${rel}`)
      }
    }
  } finally {
    check.close()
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
  // 用与 createLibrary 完全相同的目录口径做预检，不能再用原始 name 拼路径
  let targetPath: string
  try {
    targetPath = libraryDirFor(name, parent)
  } catch (err) {
    return {
      ok: false,
      files: 0,
      bytes: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
  if (
    samePath(targetPath, sourceRoot) ||
    isStrictlyInside(targetPath, sourceRoot) ||
    isStrictlyInside(sourceRoot, targetPath)
  ) {
    return {
      ok: false,
      files: 0,
      bytes: 0,
      error: '目标目录不能是当前库本身，也不能与当前库互相包含'
    }
  }
  const targetExistedBefore = existsSync(targetPath)
  if (targetExistedBefore) {
    try {
      if (readdirSync(targetPath).length > 0) {
        return { ok: false, files: 0, bytes: 0, error: '目标目录已存在且不为空' }
      }
    } catch {
      return { ok: false, files: 0, bytes: 0, error: '目标路径不是目录' }
    }
  }

  let entry: LibraryEntry | null = null
  try {
    entry = createLibrary(name, parent).entry
  } catch (err) {
    removeTargetContents(targetPath, targetExistedBefore)
    return {
      ok: false,
      files: 0,
      bytes: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
  if (!entry) return { ok: false, files: 0, bytes: 0, error: '无法创建目标资源库' }

  const targetRoot = entry.path
  const files: FileRef[] = []
  let copied = 0
  let bytes = 0
  const progress = throttleProgress(onProgress)
  try {
    // 先做 DB 快照：之后新导入的素材不会进入目标 DB；文件复制阶段再按快照校验。
    const targetDb = dbPathOf(entry)
    database.handle.pragma('wal_checkpoint(FULL)')
    database.handle.prepare('VACUUM INTO ?').run(targetDb)
    if (!existsSync(targetDb)) throw new Error('数据库快照未生成')

    // 扫一遍算总量，进度条才有分母（大库扫描本身也走 scan 阶段）
    let scanDone = 0
    let scannedBytes = 0
    for (const sub of LIBRARY_SUBDIRS) {
      const dir = join(sourceRoot, sub)
      if (existsSync(dir)) {
        scannedBytes += await collect(dir, sub, files)
        scanDone++
        progress(
          {
            phase: 'scan',
            current: scanDone,
            total: LIBRARY_SUBDIRS.length,
            bytes: scannedBytes,
            totalBytes: 0
          },
          true
        )
      }
    }
    const totalBytes = scannedBytes

    for (const file of files) {
      const dest = join(targetRoot, file.rel)
      await mkdir(join(dest, '..'), { recursive: true })
      await copyFile(file.from, dest)
      copied++
      bytes += file.size
      progress({
        phase: 'copy',
        current: copied,
        total: files.length,
        bytes,
        totalBytes,
        file: file.rel
      })
    }

    progress(
      {
        phase: 'verify',
        current: files.length,
        total: files.length,
        bytes,
        totalBytes
      },
      true
    )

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
    rewriteReferencedFiles(targetDb, sourceRoot, targetRoot)
    verifyReferencedFiles(targetDb, targetRoot)

    progress(
      {
        phase: 'done',
        current: files.length,
        total: files.length,
        bytes,
        totalBytes
      },
      true
    )
    return { ok: true, entry, path: targetRoot, files: copied, bytes }
  } catch (err) {
    try {
      unregisterLibrary(entry.id)
    } catch {
      /* 注册表回滚失败不掩盖原始错误 */
    }
    removeTargetContents(targetRoot, targetExistedBefore)
    return {
      ok: false,
      files: copied,
      bytes,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
