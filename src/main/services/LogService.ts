/**
 * Leaf · LogService（主进程）
 *
 * 用途：
 * - 内存 ring buffer 保存最近 500 条日志
 * - 错误日志立即 flush 到磁盘，便于"反馈问题"按钮打包
 * - 用户手动触发的 export 把整段 buffer 写成 zip 或 json
 *
 * 注意：本文件仅被主进程 require，**不要**被渲染进程 import。
 */

import { app } from 'electron'
import { writeFile, mkdir } from 'node:fs/promises'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { release as osRelease, type as osType } from 'node:os'
import type { LogEntry, LogExportPayload, LogPreview, TelemetryMode } from '../../shared/types'
import { database } from '../db/database'
import { redactLogText, type LogRedactionOptions } from './logRedaction'

const MAX_INMEM = 500
const FLUSH_THRESHOLD = 50
const LOG_RETENTION = 10000 // log_entries 保留最多 10000 行
const TELEMETRY_KEY = 'telemetry_mode'

class LogService {
  private buffer: LogEntry[] = []
  private unflushed: LogEntry[] = []
  private diskDir: string | null = null
  /** 当前上报模式；默认 'local'，从 pref_preferences 覆盖。 */
  private mode: TelemetryMode = 'local'
  /** I-13：路径脱敏口径只解析一次（app.getPath 在启动早期可能未就绪）。 */
  private redactionOptions: LogRedactionOptions | null = null

  /** 从 pref_preferences 读 telemetry_mode 并覆盖默认值。必须在 installDatabase() 之后调一次。 */
  loadTelemetryMode(): TelemetryMode {
    try {
      const v = database.handle
        .prepare('SELECT value FROM pref_preferences WHERE key = ?')
        .get(TELEMETRY_KEY) as { value: string } | undefined
      if (v && (v.value === 'off' || v.value === 'local' || v.value === 'remote')) {
        this.mode = v.value
      }
    } catch {
      // db 没就绪 / 没值：保持默认 'local'
    }
    return this.mode
  }

  /** 当前模式（用于 UI 显示） */
  getMode(): TelemetryMode {
    return this.mode
  }

  /** 设置模式并立即持久化。 */
  setMode(m: TelemetryMode): void {
    this.mode = m
    try {
      database.handle
        .prepare(
          `INSERT INTO pref_preferences (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .run(TELEMETRY_KEY, m, Date.now())
    } catch (e) {
      // db 没就绪：内存先记，下次启动再落库
      console.warn('[LogService] persist telemetry_mode failed:', (e as Error).message)
    }
  }

  /**
   * 是否需要把日志落库 / 落盘。
   * 'off' 时只留内存 ring buffer（最多 500 条），重启即清空；
   * 'remote' 走 local 全部路径 + 未来调 sendToRemote()（1.0 不实现）。
   */
  private shouldPersist(): boolean {
    return this.mode === 'local' || this.mode === 'remote'
  }

  private ensureDiskDir(): string {
    if (this.diskDir) return this.diskDir
    const dir = join(app.getPath('userData'), 'logs')
    this.diskDir = dir
    return dir
  }

  private getRedactionOptions(): LogRedactionOptions {
    if (this.redactionOptions) return this.redactionOptions
    try {
      this.redactionOptions = {
        homeDir: app.getPath('home'),
        userDataDir: app.getPath('userData')
      }
    } catch {
      this.redactionOptions = {}
    }
    return this.redactionOptions
  }

  log(level: LogEntry['level'], scope: string, msg: string, error?: unknown): void {
    const redaction = this.getRedactionOptions()
    const entry: LogEntry = {
      ts: Date.now(),
      level,
      scope,
      msg: redactLogText(msg, redaction),
      stack:
        error instanceof Error && error.stack ? redactLogText(error.stack, redaction) : undefined
    }
    this.buffer.push(entry)
    if (this.buffer.length > MAX_INMEM) {
      this.buffer = this.buffer.slice(-MAX_INMEM)
    }

    // off 模式：上面 ring buffer 照填（便于用户切回 local 时仍有最近 500 条），
    // 但不落库 / 不写磁盘
    if (!this.shouldPersist()) return

    // error / warn 落库
    if (level === 'error' || level === 'warn') {
      this.persistToDb(entry)
    }

    if (level === 'error') {
      this.unflushed.push(entry)
      if (this.unflushed.length >= FLUSH_THRESHOLD) {
        void this.flushToDisk()
      } else {
        void this.flushToDisk()
      }
    }

    if (level === 'error' || level === 'warn') {
      void this.pruneOldLogs()
    }
  }

  /**
   * 把单条日志写到 log_entries（同步，失败不抛）。
   * db 未就绪时静默跳过——主进程启动早期（installDatabase() 之前）的日志不能阻塞启动。
   */
  private persistToDb(entry: LogEntry): void {
    const db = database.maybeHandle
    if (!db) return
    try {
      db.prepare(
        'INSERT INTO log_entries (ts, level, scope, msg, stack, meta_json) VALUES (?, ?, ?, ?, ?, NULL)'
      ).run(entry.ts, entry.level, entry.scope, entry.msg, entry.stack ?? null)
    } catch (e) {
      // 落库失败不应阻塞日志主流程；只在 console 留痕
      console.warn('[LogService] persistToDb failed:', (e as Error).message)
    }
  }

  /**
   * 截断过期的 log_entries；按 ts 升序删到只剩 LOG_RETENTION 行。
   * 每次写完后异步调用一次，廉价、低频。
   */
  private async pruneOldLogs(): Promise<void> {
    const db = database.maybeHandle
    if (!db) return
    try {
      // 用 SQL 直接算溢出量，避免每次 COUNT 一次
      const overflowRow = db
        .prepare(
          `SELECT MAX(c) - ? AS overflow FROM (
             SELECT COUNT(*) AS c FROM log_entries
           )`
        )
        .get(LOG_RETENTION) as { overflow: number | null }
      const overflow = overflowRow.overflow ?? 0
      if (overflow <= 0) return
      db.prepare(
        `DELETE FROM log_entries WHERE id IN (
           SELECT id FROM log_entries ORDER BY ts ASC LIMIT ?
         )`
      ).run(overflow)
    } catch (e) {
      console.warn('[LogService] pruneOldLogs failed:', (e as Error).message)
    }
  }

  info(scope: string, msg: string): void {
    this.log('info', scope, msg)
  }
  warn(scope: string, msg: string, error?: unknown): void {
    this.log('warn', scope, msg, error)
  }
  error(scope: string, msg: string, error?: unknown): void {
    this.log('error', scope, msg, error)
  }

  /** 把 unflushed 错误写到磁盘，单文件 append */
  private async flushToDisk(): Promise<void> {
    if (this.unflushed.length === 0) return
    const batch = this.unflushed.slice()
    this.unflushed = []
    try {
      const dir = this.ensureDiskDir()
      await mkdir(dir, { recursive: true })
      const file = join(dir, `${new Date().toISOString().slice(0, 10)}.log`)
      const lines = batch.map((e) => JSON.stringify(e)).join('\n') + '\n'
      await writeFile(file, lines, { flag: 'a' })
    } catch (e) {
      // 写不进磁盘不应该让应用崩；只在内存留痕
      console.error('[LogService] flushToDisk failed', e)
    }
  }

  /** 立即落盘未写入的错误日志（will-quit / 崩溃兜底时调用）——
   *  攒批阈值意味着不足 50 条时平时不会 flush，退出/崩溃前不补一刀就全丢 */
  flushPending(): void {
    if (this.unflushed.length > 0) void this.flushToDisk()
  }

  /** I-13：导出前预览。buffer 里的条目在 log() 写入时已脱敏。 */
  preview(sampleSize = 5): LogPreview {
    const entries = this.buffer
    return {
      total: entries.length,
      error: entries.filter((e) => e.level === 'error').length,
      warn: entries.filter((e) => e.level === 'warn').length,
      info: entries.filter((e) => e.level === 'info').length,
      sample: entries.slice(-Math.max(1, sampleSize)).reverse()
    }
  }

  /** 用户触发：导出为 json。即便 telemetryMode='off' 也允许（用户主动行为不受模式限制） */
  async export(options: { onlyErrors?: boolean } = {}): Promise<string> {
    await this.flushToDisk()
    const entries = options.onlyErrors
      ? this.buffer.filter((e) => e.level === 'error')
      : this.buffer.slice()
    const payload: LogExportPayload = {
      entries,
      meta: {
        platform: process.platform,
        arch: process.arch,
        appVersion: app.getVersion(),
        exportedAt: Date.now()
      }
    }
    const dir = this.ensureDiskDir()
    const file = join(dir, `export-${Date.now()}.json`)
    await writeFile(file, JSON.stringify(payload, null, 2), { flag: 'w' })
    return file
  }

  /** 内存里的最近 N 条 */
  recent(n = 100): LogEntry[] {
    return this.buffer.slice(-n)
  }

  private crashFlagPath(): string {
    return join(app.getPath('userData'), 'crash-reporting.json')
  }

  private crashDir(): string {
    return join(app.getPath('userData'), 'crashes')
  }

  /** I-14：本地崩溃报告默认关，开关落 userData 文件（DB 损坏时也能读）。 */
  getCrashReportingEnabled(): boolean {
    try {
      const raw = readFileSync(this.crashFlagPath(), 'utf8')
      return (JSON.parse(raw) as { enabled?: boolean }).enabled === true
    } catch {
      return false
    }
  }

  setCrashReportingEnabled(enabled: boolean): void {
    try {
      mkdirSync(app.getPath('userData'), { recursive: true })
      writeFileSync(this.crashFlagPath(), JSON.stringify({ enabled }, null, 2), 'utf8')
    } catch (e) {
      console.warn('[LogService] persist crash reporting flag failed:', (e as Error).message)
    }
  }

  /**
   * I-14：崩溃包只写本地 JSON（错误栈 + 最近 100 条脱敏日志 + 版本），
   * 保留最近 10 份；不自动上传、不包含素材路径/API Key。
   */
  captureCrash(kind: string, error: unknown): string | null {
    if (!this.getCrashReportingEnabled()) return null
    try {
      const dir = this.crashDir()
      mkdirSync(dir, { recursive: true })
      const err = error instanceof Error ? error : new Error(String(error))
      const payload = {
        kind: 'leaf-crash',
        crashKind: kind,
        at: new Date().toISOString(),
        app: { version: app.getVersion(), packaged: app.isPackaged },
        runtime: {
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node
        },
        os: { platform: process.platform, arch: process.arch, release: osRelease() },
        error: { name: err.name, message: err.message, stack: err.stack ?? '' },
        logs: this.buffer.slice(-100)
      }
      const file = join(dir, `crash-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`)
      const redacted = redactLogText(JSON.stringify(payload, null, 2), this.getRedactionOptions())
      writeFileSync(file, redacted, 'utf8')
      const files = readdirSync(dir)
        .filter((f) => f.startsWith('crash-') && f.endsWith('.json'))
        .sort()
        .reverse()
      for (const stale of files.slice(10)) {
        try {
          unlinkSync(join(dir, stale))
        } catch {
          // 清理失败不影响本次写入
        }
      }
      return file
    } catch (e) {
      console.warn('[LogService] capture crash failed:', (e as Error).message)
      return null
    }
  }

  listCrashes(): Array<{ file: string; bytes: number; mtime: number }> {
    const dir = this.crashDir()
    if (!existsSync(dir)) return []
    try {
      return readdirSync(dir)
        .filter((f) => f.startsWith('crash-') && f.endsWith('.json'))
        .sort()
        .reverse()
        .map((f) => {
          const p = join(dir, f)
          const st = statSync(p)
          return { file: p, bytes: st.size, mtime: st.mtimeMs }
        })
    } catch {
      return []
    }
  }

  /**
   * K-08：导出诊断包（单 JSON，可直接发给维护者）。
   * 含运行环境、脱敏后的日志与数据库体量/完整性摘要；不含素材路径、API Key。
   */
  async exportDiagnostics(): Promise<string> {
    await this.flushToDisk()
    const db: Record<string, unknown> = { ok: false }
    try {
      const handle = database.handle
      const dbPath = database.resolvePath()
      const stat = statSync(dbPath)
      const pragma = (name: string): unknown =>
        (handle.pragma(name) as Array<Record<string, unknown>>)[0] ?? null
      const count = (table: string): number => {
        try {
          return (handle.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
        } catch {
          return -1
        }
      }
      const version = handle.prepare('SELECT MAX(version) AS v FROM meta').get() as {
        v: number | null
      }
      db.ok = true
      db.path = dbPath
      db.bytes = stat.size
      db.schemaVersion = version.v ?? 0
      db.photoCount = count('photo_photos')
      db.tagCount = count('tag_tags')
      db.folderCount = count('photo_folders')
      db.pageCount = pragma('page_count')
      db.freePages = pragma('freelist_count')
      db.integrity = handle.pragma('quick_check', { simple: true })
    } catch (e) {
      db.error = (e as Error).message
    }

    const payload = {
      kind: 'leaf-diagnostics',
      generatedAt: new Date().toISOString(),
      app: { version: app.getVersion(), packaged: app.isPackaged },
      runtime: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node
      },
      os: { platform: process.platform, arch: process.arch, type: osType(), release: osRelease() },
      db,
      logs: this.buffer.slice()
    }
    const dir = this.ensureDiskDir()
    const file = join(dir, `diagnostics-${Date.now()}.json`)
    const redacted = redactLogText(JSON.stringify(payload, null, 2), this.getRedactionOptions())
    await writeFile(file, redacted, { flag: 'w' })
    return file
  }
}

export const log = new LogService()

/** 主进程全局兜底（接 uncaughtException / unhandledRejection） */
export function installGlobalLogHandlers(): void {
  process.on('uncaughtException', (err) => {
    log.error('uncaughtException', err.message, err)
    log.captureCrash('uncaughtException', err)
  })
  process.on('unhandledRejection', (reason) => {
    log.error('unhandledRejection', String(reason), reason)
    log.captureCrash('unhandledRejection', reason)
  })
}

/**
 * J-09：主进程 console.warn/error 统一进 LogService。
 * 很多老代码只在 catch 里 console.warn，没有 scope/堆栈；包一层后至少能进
 * 内存 ring buffer、落库、导出诊断包。带重入锁：LogService 自身落库失败会
 * console.warn，若不拦住会递归。
 */
let consoleBridged = false
let consoleBridging = false

export function installConsoleBridge(): void {
  if (consoleBridged) return
  consoleBridged = true
  const originalWarn = console.warn.bind(console)
  const originalError = console.error.bind(console)

  const formatArg = (v: unknown): string => {
    if (v instanceof Error) return v.message
    if (typeof v === 'string') return v
    try {
      return JSON.stringify(v)
    } catch {
      return String(v)
    }
  }
  const write = (level: 'warn' | 'error', args: unknown[]): void => {
    if (consoleBridging) return
    consoleBridging = true
    try {
      const message = args.map(formatArg).join(' ').slice(0, 2000)
      const err = args.find((a) => a instanceof Error) as Error | undefined
      log.log(level, 'console', message, err)
    } catch {
      /* 日志桥自身失败绝不递归、不影响业务 */
    } finally {
      consoleBridging = false
    }
  }

  console.warn = (...args: unknown[]): void => {
    originalWarn(...args)
    write('warn', args)
  }
  console.error = (...args: unknown[]): void => {
    originalError(...args)
    write('error', args)
  }
}
