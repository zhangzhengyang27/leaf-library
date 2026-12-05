/**
 * Leaf · SQLite 数据库单例
 *
 * 职责：
 * - 维护全局唯一的 better-sqlite3.Database handle
 * - 首次访问时懒打开 userData/leaf.db
 * - 启用 WAL / foreign_keys / synchronous=NORMAL
 * - 按版本号顺序跑 migrations
 * - app.on('will-quit') 时 close
 *
 * 任何 prepare / exec 失败必须抛错，不静默吞错。
 */

import { app } from 'electron'
import Database from 'better-sqlite3'
import { registerSqlFunctions } from './registerFunctions'
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backupDatabase } from './backup'
import { migrations, type Migration } from './migrations'

const DB_FILE = 'leaf.db'

/** I-17：迁移失败时携带迁移前快照，供 ensureOpen 自动回滚 */
class MigrationError extends Error {
  constructor(
    message: string,
    readonly snapshot?: string
  ) {
    super(message)
    this.name = 'MigrationError'
  }
}

/**
 * I-17：用迁移前快照覆盖当前库。调用方必须先关闭数据库连接；
 * 同时清掉 -wal/-shm，避免旧 WAL 回放把失败迁移的页又写回去。
 */
export function restoreDatabaseSnapshot(dbPath: string, snapshot: string): void {
  if (!existsSync(snapshot)) throw new Error(`迁移前快照不存在：${snapshot}`)
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true })
    } catch {
      /* 文件被占用时让 copy 抛更明确的错误 */
    }
  }
  copyFileSync(snapshot, dbPath)
  if (existsSync(`${snapshot}-wal`)) copyFileSync(`${snapshot}-wal`, `${dbPath}-wal`)
}

/** D-013：激活库 db 路径覆盖（启动早期 setDatabasePath，重启切库） */
let dbPathOverride: string | null = null
export function setDatabasePath(p: string): void {
  dbPathOverride = p
}

class LeafDatabase {
  private db: Database.Database | null = null
  private dbPath: string | null = null

  /** 拿到 raw Database handle（仅供 service 层使用，不外泄到 IPC） */
  get handle(): Database.Database {
    this.ensureOpen()
    return this.db as Database.Database
  }

  /** 主动打开数据库（幂等）；通常用于 app.whenReady() 之后的预热 */
  open(): void {
    this.ensureOpen()
  }

  /** 仅在已打开时返回，否则 null（用于 service 容错） */
  get maybeHandle(): Database.Database | null {
    return this.db
  }

  /** 解析 leaf.db 绝对路径 */
  resolvePath(): string {
    // D-013 多资源库：启动早期由 libraryRegistry 设定激活库的 db 路径
    if (dbPathOverride) return dbPathOverride
    return join(app.getPath('userData'), DB_FILE)
  }

  private ensureOpen(): void {
    if (this.db) return
    if (!app.isReady()) {
      throw new Error('[database] called before app.isReady(); defer until whenReady')
    }

    const dbPath = this.resolvePath()
    this.dbPath = dbPath

    // 备份失败不应阻塞启动；按库分目录、每天最多一次（见 db/backup.ts）
    try {
      const result = backupDatabase({
        dbPath,
        userDataDir: app.getPath('userData')
      })
      if (result.created) console.info('[database] backup created:', result.path)
    } catch (e) {
      console.warn('[database] backup skipped:', (e as Error).message)
    }

    const db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('synchronous = NORMAL')
    db.pragma('temp_store = MEMORY')
    // better-sqlite3 默认 5000ms，显式声明防止上游默认变更
    db.pragma('busy_timeout = 5000')
    // 自定义 SQL 函数（color_close 等）必须在任何下推查询之前注册
    registerSqlFunctions(db)

    // 先迁移成功再缓存 handle：迁移失败时绝不能让后续 ensureOpen()
    // 拿到缺列 schema 的连接「带病运行」（表现为各处 no such column 随机报错）
    try {
      this.runMigrations(db)
    } catch (e) {
      try {
        db.close()
      } catch {
        // ignore
      }
      // I-17：有迁移前快照时自动回滚，避免半升级的库继续被打开
      if (e instanceof MigrationError && e.snapshot) {
        try {
          restoreDatabaseSnapshot(dbPath, e.snapshot)
          throw new Error(`数据库迁移失败，已自动回滚到迁移前快照。${(e as Error).message}`, {
            cause: e
          })
        } catch (restoreError) {
          if ((restoreError as Error).cause === e) throw restoreError
          throw new Error(
            `数据库迁移失败，且自动回滚失败：${(restoreError as Error).message}。` +
              `请手动用快照恢复：${e.snapshot}`,
            { cause: e }
          )
        }
      }
      throw e
    }
    this.db = db
  }

  private runMigrations(db: Database.Database): void {
    // meta 表用于跟踪 migration 版本
    db.exec(`CREATE TABLE IF NOT EXISTS meta (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )`)

    const row = db.prepare('SELECT MAX(version) AS v FROM meta').get() as { v: number | null }
    let current = row.v ?? 0
    const latest = migrations.reduce((max, m) => Math.max(max, m.version), 0)

    // I-17：旧版应用打开新版库时明确拒绝，不能在缺列/多列 schema 上带病运行
    if (current > latest) {
      throw new Error(
        `数据库 schema v${current} 高于当前应用支持的 v${latest}。` +
          `请升级 Leaf 后再打开此库，或从备份恢复旧版本数据库。`
      )
    }

    // I-17：有实际迁移时强制留一份迁移前快照（不受 50MB/每天一次限制）
    let snapshot: string | undefined
    if (current > 0 && current < latest && this.dbPath) {
      try {
        // 先 checkpoint，保证主库文件自身一致；迁移尚未开始，没有新写入
        db.pragma('wal_checkpoint(FULL)')
        const result = backupDatabase({
          dbPath: this.dbPath,
          userDataDir: app.getPath('userData'),
          force: true,
          label: `pre-migration-v${latest}`
        })
        if (result.created) snapshot = result.path
      } catch (e) {
        console.warn('[database] pre-migration snapshot skipped:', (e as Error).message)
      }
    }

    try {
      for (const m of migrations) {
        if (m.version <= current) continue
        const tx = db.transaction(() => {
          m.up(db)
          db.prepare('INSERT INTO meta (version, applied_at) VALUES (?, ?)').run(
            m.version,
            Date.now()
          )
        })
        tx()
        current = m.version
      }
    } catch (e) {
      const hint = snapshot ? `\n迁移前快照：${snapshot}` : ''
      throw new MigrationError(
        `数据库迁移到 v${latest} 失败：${(e as Error).message}${hint}`,
        snapshot
      )
    }
  }

  close(): void {
    if (this.db) {
      // SQLite 官方建议：连接关闭前跑一次 optimize，把本次会话的查询模式
      // 沉淀为统计信息（等价 ANALYZE 的增量版），长期让查询计划更优
      try {
        this.db.pragma('optimize')
      } catch {
        // ignore
      }
      try {
        this.db.close()
      } catch (e) {
        console.warn('[database] close failed:', (e as Error).message)
      }
      this.db = null
    }
  }

  /** 调试/测试用：拿到当前已应用版本 */
  currentVersion(): number {
    this.ensureOpen()
    const row = this.db.prepare('SELECT MAX(version) AS v FROM meta').get() as { v: number | null }
    return row.v ?? 0
  }

  /** 调试/测试用：db 文件绝对路径 */
  path(): string {
    if (!this.dbPath) this.dbPath = this.resolvePath()
    return this.dbPath
  }
}

export const database = new LeafDatabase()

/**
 * 主进程入口安装函数。
 * 必须在 app.whenReady() 之后调用一次。
 */
export function installDatabase(): void {
  database.open()
}

/**
 * 主进程退出前清理。
 */
export function uninstallDatabase(): void {
  database.close()
}

export type { Migration }
