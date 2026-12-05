/**
 * I-04：库快照（DB + 原文件 + 缩略图 + 附属目录）的纯文件层。
 *
 * 只做「可验证、可回滚」的复制/恢复，不弹窗、不重启；Electron 交互放在 dbBackup.ts。
 * 快照目录布局：
 *   leaf-snapshot-YYYYMMDD-HHmmss/
 *     snapshot.json          # 格式/版本/文件清单/SHA256/总量
 *     db/leaf.db             # 已 close 的数据库主文件
 *     library/images/...     # 原文件副本（库内 images/YYMM）
 *     library/thumbs/...     # 缩略图缓存
 *     library/<dir>/...      # 其余附属目录
 *
 * 恢复前逐项校验 SHA256 与相对路径（禁止 ../ 逃逸）；现有目录/DB 不删除，
 * 一律改名成 `<name>.pre-restore-<时间戳>` 保留回滚。
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { sha256File } from '../services/BackupIntegrity'

export const SNAPSHOT_FORMAT = 'leaf-library-snapshot'
export const SNAPSHOT_VERSION = 1

export interface SnapshotDirEntry {
  /** 目录名，如 images / thumbs；恢复时落到库根同名目录 */
  name: string
  /** 快照内相对路径，如 library/images */
  relPath: string
  bytes: number
  files: number
}

export interface SnapshotManifest {
  format: typeof SNAPSHOT_FORMAT
  version: number
  createdAt: number
  appVersion: string
  db: {
    relPath: string
    sha256: string
    bytes: number
    /** close 后一般不存在；存在则一并备份/恢复 */
    walRelPath?: string
    walSha256?: string
  }
  dirs: SnapshotDirEntry[]
  totals: { bytes: number; files: number }
}

export interface SnapshotSourceDir {
  name: string
  path: string
}

export interface SnapshotBuildResult {
  dir: string
  manifest: SnapshotManifest
}

export interface SnapshotEstimate {
  bytes: number
  files: number
  dirs: Array<{ name: string; bytes: number; files: number }>
}

function dirStats(dir: string): { bytes: number; files: number } {
  let bytes = 0
  let files = 0
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const p = join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) walk(p)
      else if (entry.isFile()) {
        try {
          bytes += statSync(p).size
          files += 1
        } catch {
          /* 正在被删除的文件不计入 */
        }
      }
    }
  }
  if (!existsSync(dir)) return { bytes, files }
  walk(dir)
  return { bytes, files }
}

function uniqueDir(parent: string, base: string): string {
  let candidate = join(parent, base)
  let i = 2
  while (existsSync(candidate)) {
    candidate = join(parent, `${base}-${i}`)
    i += 1
  }
  return candidate
}

function safeRelPath(value: string): string {
  if (!value || isAbsolute(value)) throw new Error(`快照清单路径非法：${value}`)
  const normalized = value.replace(/\\/g, '/')
  if (normalized.split('/').includes('..')) throw new Error(`快照清单路径越界：${value}`)
  return normalized
}

export function estimateSnapshot(dbPath: string, dirs: SnapshotSourceDir[]): SnapshotEstimate {
  let bytes = 0
  let files = 0
  if (existsSync(dbPath)) {
    bytes += statSync(dbPath).size
    files += 1
  }
  const wal = `${dbPath}-wal`
  if (existsSync(wal)) {
    bytes += statSync(wal).size
    files += 1
  }
  const rows = dirs.map((dir) => {
    const s = dirStats(dir.path)
    bytes += s.bytes
    files += s.files
    return { name: dir.name, ...s }
  })
  return { bytes, files, dirs: rows }
}

/** 生成快照；调用前必须已 database.close()。失败会删掉半成品目录。 */
export async function buildSnapshot(options: {
  dbPath: string
  dirs: SnapshotSourceDir[]
  parentDir: string
  appVersion: string
  now?: Date
}): Promise<SnapshotBuildResult> {
  const { dbPath, dirs, parentDir, appVersion } = options
  if (!existsSync(dbPath)) throw new Error('数据库文件不存在，无法创建快照')
  mkdirSync(parentDir, { recursive: true })
  const stamp = (options.now ?? new Date())
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..*$/, '')
    .replace('T', '-')
  const target = uniqueDir(parentDir, `leaf-snapshot-${stamp}`)

  // 目标目录不能在任一源目录内部，否则 cpSync 会把自己复制进去
  const targetResolved = resolve(target)
  for (const dir of dirs) {
    const rel = relative(resolve(dir.path), targetResolved)
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
      throw new Error(`快照目录不能放在 ${dir.name} 内部`)
    }
  }

  mkdirSync(join(target, 'db'), { recursive: true })
  mkdirSync(join(target, 'library'), { recursive: true })

  try {
    const dbRel = 'db/leaf.db'
    copyFileSync(dbPath, join(target, dbRel))
    const dbSha = await sha256File(join(target, dbRel))
    const dbBytes = statSync(join(target, dbRel)).size

    let walRel: string | undefined
    let walSha: string | undefined
    const wal = `${dbPath}-wal`
    if (existsSync(wal)) {
      walRel = 'db/leaf.db-wal'
      copyFileSync(wal, join(target, walRel))
      walSha = await sha256File(join(target, walRel))
    }

    const entries: SnapshotDirEntry[] = []
    for (const dir of dirs) {
      if (!existsSync(dir.path) || !lstatSync(dir.path).isDirectory()) continue
      const relPath = `library/${dir.name}`
      cpSync(dir.path, join(target, relPath), {
        recursive: true,
        preserveTimestamps: true,
        dereference: false
      })
      const s = dirStats(dir.path)
      entries.push({ name: dir.name, relPath, bytes: s.bytes, files: s.files })
    }

    const totals = entries.reduce(
      (acc, entry) => ({ bytes: acc.bytes + entry.bytes, files: acc.files + entry.files }),
      { bytes: dbBytes + (walRel ? statSync(join(target, walRel)).size : 0), files: walRel ? 2 : 1 }
    )
    const manifest: SnapshotManifest = {
      format: SNAPSHOT_FORMAT,
      version: SNAPSHOT_VERSION,
      createdAt: Date.now(),
      appVersion,
      db: { relPath: dbRel, sha256: dbSha, bytes: dbBytes, walRelPath: walRel, walSha256: walSha },
      dirs: entries,
      totals
    }
    writeFileSync(join(target, 'snapshot.json'), JSON.stringify(manifest, null, 2), 'utf8')
    return { dir: target, manifest }
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  }
}

export function readSnapshotManifest(dir: string): SnapshotManifest {
  const p = join(dir, 'snapshot.json')
  if (!existsSync(p)) throw new Error('不是 Leaf 库快照：缺少 snapshot.json')
  const raw = JSON.parse(readFileSync(p, 'utf8')) as Partial<SnapshotManifest>
  if (raw.format !== SNAPSHOT_FORMAT) throw new Error('快照格式不匹配')
  if (raw.version !== SNAPSHOT_VERSION) throw new Error(`快照版本不支持：${raw.version}`)
  if (!raw.db || typeof raw.db.relPath !== 'string' || typeof raw.db.sha256 !== 'string') {
    throw new Error('快照清单缺少数据库信息')
  }
  safeRelPath(raw.db.relPath)
  if (raw.db.walRelPath) safeRelPath(raw.db.walRelPath)
  if (!Array.isArray(raw.dirs)) throw new Error('快照清单缺少目录列表')
  const seenNames = new Set<string>()
  for (const entry of raw.dirs) {
    if (!entry || typeof entry.name !== 'string' || typeof entry.relPath !== 'string') {
      throw new Error('快照清单目录项非法')
    }
    if (!/^[A-Za-z0-9._-]+$/.test(entry.name)) throw new Error(`目录名非法：${entry.name}`)
    if (seenNames.has(entry.name)) throw new Error(`快照清单目录重复：${entry.name}`)
    seenNames.add(entry.name)
    safeRelPath(entry.relPath)
  }
  return raw as SnapshotManifest
}

export async function verifySnapshot(dir: string): Promise<SnapshotManifest> {
  const manifest = readSnapshotManifest(dir)
  const dbFile = join(dir, safeRelPath(manifest.db.relPath))
  if (!existsSync(dbFile)) throw new Error('快照内数据库文件缺失')
  const actual = await sha256File(dbFile)
  if (actual !== manifest.db.sha256) throw new Error('快照数据库 SHA256 不匹配，文件可能损坏')
  if (manifest.db.walRelPath) {
    const walFile = join(dir, safeRelPath(manifest.db.walRelPath))
    if (!existsSync(walFile)) throw new Error('快照内 WAL 文件缺失')
    if ((await sha256File(walFile)) !== manifest.db.walSha256) {
      throw new Error('快照 WAL SHA256 不匹配，文件可能损坏')
    }
  }
  for (const entry of manifest.dirs) {
    if (!existsSync(join(dir, safeRelPath(entry.relPath)))) {
      throw new Error(`快照内目录缺失：${entry.name}`)
    }
  }
  return manifest
}

export interface SnapshotRestoreResult {
  restoredDirs: string[]
  backups: string[]
}

/**
 * 用快照覆盖当前库。调用前必须已 database.close()；调用方负责重启。
 * 现有 DB 与目录改名保留（`.pre-restore-<suffix>`），不删除。
 */
export async function restoreSnapshot(options: {
  snapshotDir: string
  destRoot: string
  dbTargetPath: string
  suffix?: string
}): Promise<SnapshotRestoreResult> {
  const { snapshotDir, destRoot, dbTargetPath } = options
  const manifest = await verifySnapshot(snapshotDir)
  const suffix = options.suffix ?? String(Date.now())
  const backups: string[] = []
  const restoredDirs: string[] = []
  const rollback: Array<{ backup: string; original: string }> = []
  const created: string[] = []

  const backupExisting = (p: string): void => {
    if (!existsSync(p)) return
    let target = `${p}.pre-restore-${suffix}`
    let i = 2
    while (existsSync(target)) target = `${p}.pre-restore-${suffix}-${i++}`
    renameSync(p, target)
    backups.push(target)
    rollback.push({ backup: target, original: p })
  }

  const copyDir = (source: string, target: string): void => {
    backupExisting(target)
    cpSync(source, target, {
      recursive: true,
      preserveTimestamps: true,
      dereference: false
    })
    created.push(target)
  }

  try {
    // 先备份 DB，再备份目录；任何一步失败都按逆序回滚到原状
    backupExisting(dbTargetPath)
    for (const suffixName of ['-wal', '-shm']) {
      if (existsSync(`${dbTargetPath}${suffixName}`)) {
        backupExisting(`${dbTargetPath}${suffixName}`)
      }
    }

    copyFileSync(join(snapshotDir, safeRelPath(manifest.db.relPath)), dbTargetPath)
    if (manifest.db.walRelPath) {
      copyFileSync(join(snapshotDir, safeRelPath(manifest.db.walRelPath)), `${dbTargetPath}-wal`)
    }

    for (const entry of manifest.dirs) {
      copyDir(join(snapshotDir, safeRelPath(entry.relPath)), join(destRoot, entry.name))
      restoredDirs.push(entry.name)
    }
    return { restoredDirs, backups }
  } catch (error) {
    // 回滚：先删掉半成品，再把备份改名回原位；回滚失败时把备份路径带进错误信息
    const failed: string[] = []
    for (const target of [...created].reverse()) {
      try {
        rmSync(target, { recursive: true, force: true })
      } catch {
        failed.push(target)
      }
    }
    for (const item of [...rollback].reverse()) {
      try {
        if (existsSync(item.original)) rmSync(item.original, { recursive: true, force: true })
        renameSync(item.backup, item.original)
      } catch {
        failed.push(item.backup)
      }
    }
    const detail = failed.length
      ? `；以下备份未能自动回滚，请手动处理：${failed.join('、')}`
      : '；已自动回滚到恢复前状态'
    throw new Error(`快照恢复失败：${(error as Error).message}${detail}`)
  }
}

/** 快照清单摘要文案（UI 确认框用） */
export function describeSnapshot(manifest: SnapshotManifest): string {
  const mb = (n: number): string => `${(n / 1024 / 1024).toFixed(1)} MB`
  const names = manifest.dirs.map((d) => d.name).join(' / ') || '无附属目录'
  return `创建于 ${new Date(manifest.createdAt).toLocaleString()}，${mb(manifest.totals.bytes)}，${manifest.totals.files} 个文件；包含 ${names}`
}

/** 目录名里的时间戳（仅用于测试/日志） */
export function snapshotDirName(dir: string): string {
  return basename(dir)
}

/** 诊断用：manifest 指纹 */
export function snapshotFingerprint(manifest: SnapshotManifest): string {
  return createHash('sha256')
    .update(JSON.stringify({ db: manifest.db.sha256, dirs: manifest.dirs }))
    .digest('hex')
    .slice(0, 12)
}
