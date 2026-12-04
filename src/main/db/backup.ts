/**
 * 启动时的数据库快照备份。
 *
 * 旧实现（database.ts 内联）有三个问题：
 * 1. 每次启动只要 DB ≥ 50MB 就同步全量复制，大库每次启动都卡在窗口出现之前；
 * 2. 备份固定叫 `leaf.db.bak.<ts>` 放在 userData 根，多库共用一个前缀；
 * 3. 多库共用「保留 3 份」额度——A 库的备份会被 B 库的启动挤掉，恢复时也分不清来源。
 *
 * 现在按「库目录 hash」分目录、文件名带库名、每天最多一次、每库各自保留 3 份。
 * 仍在数据库 open 之前同步复制（主文件 + -wal），保证拿到的是未被本进程改写的快照。
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

export const BACKUP_THRESHOLD_BYTES = 50 * 1024 * 1024 // 50 MB
export const BACKUP_KEEP = 3

export interface BackupDeps {
  exists: (p: string) => boolean
  statSize: (p: string) => number
  mkdir: (p: string) => void
  copy: (from: string, to: string) => void
  rename: (from: string, to: string) => void
  list: (dir: string) => string[]
  remove: (p: string) => void
  now: () => Date
}

const defaultDeps: BackupDeps = {
  exists: existsSync,
  statSize: (p) => statSync(p).size,
  mkdir: (p) => mkdirSync(p, { recursive: true }),
  copy: copyFileSync,
  rename: renameSync,
  list: (dir) => readdirSync(dir),
  remove: (p) => unlinkSync(p),
  now: () => new Date()
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** 2026-12-04 → 20261204（按本地时区，用户感知的“今天”） */
export function dayStamp(d: Date): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`
}

/** 2026-12-04 14:30:05 → 20261204-143005 */
export function backupStamp(d: Date): string {
  return `${dayStamp(d)}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
}

/** 每个库独立目录：userData/backups/<库目录 hash 前 8 位>/ */
export function backupDirFor(userDataDir: string, dbPath: string): string {
  const hash = createHash('sha1').update(dirname(dbPath)).digest('hex').slice(0, 8)
  return join(userDataDir, 'backups', hash)
}

export interface BackupResult {
  created: boolean
  /** created=true 时的备份主文件路径 */
  path?: string
  reason?: 'missing' | 'below-threshold' | 'already-backed-up-today'
}

export interface BackupOptions {
  dbPath: string
  userDataDir: string
  thresholdBytes?: number
  keep?: number
  /** 忽略阈值与“今天已备份”检查（迁移前强制快照） */
  force?: boolean
  /** 文件名中的场景标签，如 pre-migration-v30；只保留字母数字与 - */
  label?: string
  deps?: Partial<BackupDeps>
}

/**
 * 需要时复制一份快照；任何异常向上抛，由调用方决定是否忽略（启动不应因备份失败中断）。
 */
export function backupDatabase(opts: BackupOptions): BackupResult {
  const deps: BackupDeps = { ...defaultDeps, ...opts.deps }
  const threshold = opts.thresholdBytes ?? BACKUP_THRESHOLD_BYTES
  const keep = opts.keep ?? BACKUP_KEEP
  const { dbPath, userDataDir } = opts

  if (!deps.exists(dbPath)) return { created: false, reason: 'missing' }
  if (!opts.force && deps.statSize(dbPath) < threshold)
    return { created: false, reason: 'below-threshold' }

  const dir = backupDirFor(userDataDir, dbPath)
  deps.mkdir(dir)

  const base = basename(dbPath)
  const prefix = `${base}.`
  const existing = deps
    .list(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.bak'))
    .sort()
    .reverse()

  const now = deps.now()
  const today = dayStamp(now)
  if (!opts.force && existing.some((f) => f.startsWith(`${prefix}${today}-`))) {
    return { created: false, reason: 'already-backed-up-today' }
  }

  const label = opts.label?.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40)
  const stem = label ? `${base}.${label}` : base
  const bak = join(dir, `${stem}.${backupStamp(now)}.bak`)
  // 先写 .tmp 再改名：中途崩溃留下的半截文件不会被当成「今天已备份」
  deps.copy(dbPath, `${bak}.tmp`)
  // 主文件之外还有 -wal 未 checkpoint 的最近提交；一并拷贝才能完整恢复
  const wal = `${dbPath}-wal`
  if (deps.exists(wal)) deps.copy(wal, `${bak}-wal.tmp`)
  deps.rename(`${bak}.tmp`, bak)
  if (deps.exists(`${bak}-wal.tmp`)) deps.rename(`${bak}-wal.tmp`, `${bak}-wal`)

  // 只清理本库的备份（同前缀），不碰其它库的目录/文件。
  // existing 不含刚写的这份，所以保留额度要减 1，最终正好是 keep 份。
  for (const stale of existing.slice(Math.max(0, keep - 1))) {
    try {
      deps.remove(join(dir, stale))
      deps.remove(join(dir, `${stale}-wal`))
    } catch {
      // 清理失败不影响本次备份
    }
  }

  return { created: true, path: bak }
}
