/**
 * Leaf × Frond · 应用域数据库（leaf-app.db）
 *
 * 职责：
 * - 独立于每个素材库的 library 数据库，存放 Frond 全局数据（片段/番茄钟/笔记/提醒等）
 * - WAL / foreign_keys / synchronous=NORMAL / busy_timeout
 * - 按版本号顺序执行 app-migrations
 * - 迁移前强制快照、失败自动回滚（复用 Leaf 的 backupDatabase / restoreDatabaseSnapshot）
 * - 应用退出时关闭连接
 */

import { app } from 'electron'
import Database from 'better-sqlite3'
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backupDatabase } from './backup'
import { appMigrations, type AppMigration } from './app-migrations'

const APP_DB_FILE = 'leaf-app.db'
const META_TABLE = 'app_meta'

class AppMigrationError extends Error {
  constructor(
    message: string,
    readonly snapshot?: string
  ) {
    super(message)
    this.name = 'AppMigrationError'
  }
}

let appDbPathOverride: string | null = null

/** 测试/便携模式覆盖应用域数据库路径（必须在首次 open 前调用） */
export function setAppDatabasePath(dbPath: string): void {
  appDbPathOverride = dbPath
}

export function restoreAppDatabaseSnapshot(dbPath: string, snapshot: string): void {
  if (!existsSync(snapshot)) throw new Error(`应用域迁移前快照不存在：${snapshot}`)
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true })
    } catch {
      // 文件被占用时让 copyFileSync 抛出更明确的错误
    }
  }
  copyFileSync(snapshot, dbPath)
  if (existsSync(`${snapshot}-wal`)) copyFileSync(`${snapshot}-wal`, `${dbPath}-wal`)
}

export class LeafAppDatabase {
  private db: Database.Database | null = null
  private dbPath: string | null = null

  get handle(): Database.Database {
    return this.ensureOpen()
  }

  get maybeHandle(): Database.Database | null {
    return this.db
  }

  open(): void {
    this.ensureOpen()
  }

  resolvePath(): string {
    if (appDbPathOverride) return appDbPathOverride
    return join(app.getPath('userData'), APP_DB_FILE)
  }

  private ensureOpen(): Database.Database {
    if (this.db) return this.db
    if (!app.isReady() && !appDbPathOverride) {
      throw new Error('[appDatabase] called before app.isReady(); defer until whenReady')
    }

    const dbPath = this.resolvePath()
    this.dbPath = dbPath

    try {
      const result = backupDatabase({
        dbPath,
        userDataDir: appDbPathOverride ? join(dbPath, '..') : app.getPath('userData')
      })
      if (result.created) console.info('[appDatabase] backup created:', result.path)
    } catch (error) {
      console.warn('[appDatabase] backup skipped:', (error as Error).message)
    }

    const db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('synchronous = NORMAL')
    db.pragma('temp_store = MEMORY')
    db.pragma('busy_timeout = 5000')

    try {
      this.runMigrations(db)
    } catch (error) {
      try {
        db.close()
      } catch {
        // ignore close failure; original migration error is more useful
      }
      if (error instanceof AppMigrationError && error.snapshot) {
        try {
          restoreAppDatabaseSnapshot(dbPath, error.snapshot)
          throw new Error(`应用域数据库迁移失败，已自动回滚到迁移前快照。${error.message}`, {
            cause: error
          })
        } catch (restoreError) {
          if ((restoreError as Error).cause === error) throw restoreError
          throw new Error(
            `应用域数据库迁移失败，且自动回滚失败：${(restoreError as Error).message}。` +
              `请手动用快照恢复：${error.snapshot}`,
            { cause: error }
          )
        }
      }
      throw error
    }
    this.db = db
    return db
  }

  private runMigrations(db: Database.Database): void {
    db.exec(`CREATE TABLE IF NOT EXISTS ${META_TABLE} (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )`)

    const row = db.prepare(`SELECT MAX(version) AS v FROM ${META_TABLE}`).get() as {
      v: number | null
    }
    let current = row.v ?? 0
    const latest = appMigrations.reduce((max, m) => Math.max(max, m.version), 0)

    if (current > latest) {
      throw new Error(
        `应用域数据库 schema v${current} 高于当前应用支持的 v${latest}。` +
          `请升级应用后再打开，或从备份恢复旧版本数据库。`
      )
    }

    let snapshot: string | undefined
    if (current > 0 && current < latest && this.dbPath) {
      try {
        db.pragma('wal_checkpoint(FULL)')
        const result = backupDatabase({
          dbPath: this.dbPath,
          userDataDir: appDbPathOverride ? join(this.dbPath, '..') : app.getPath('userData'),
          force: true,
          label: `pre-migration-v${latest}`
        })
        if (result.created) snapshot = result.path
      } catch (error) {
        console.warn('[appDatabase] pre-migration snapshot skipped:', (error as Error).message)
      }
    }

    try {
      for (const migration of appMigrations) {
        if (migration.version <= current) continue
        const tx = db.transaction(() => {
          migration.up(db)
          db.prepare(`INSERT INTO ${META_TABLE} (version, applied_at) VALUES (?, ?)`).run(
            migration.version,
            Date.now()
          )
        })
        tx()
        current = migration.version
      }
    } catch (error) {
      const hint = snapshot ? `\n迁移前快照：${snapshot}` : ''
      throw new AppMigrationError(
        `应用域数据库迁移到 v${latest} 失败：${(error as Error).message}${hint}`,
        snapshot
      )
    }
  }

  close(): void {
    if (!this.db) return
    try {
      this.db.pragma('optimize')
    } catch {
      // ignore optimize failure
    }
    try {
      this.db.close()
    } catch (error) {
      console.warn('[appDatabase] close failed:', (error as Error).message)
    }
    this.db = null
  }

  currentVersion(): number {
    const db = this.ensureOpen()
    const row = db.prepare(`SELECT MAX(version) AS v FROM ${META_TABLE}`).get() as {
      v: number | null
    }
    return row.v ?? 0
  }

  path(): string {
    if (!this.dbPath) this.dbPath = this.resolvePath()
    return this.dbPath
  }
}

export const appDatabase = new LeafAppDatabase()

/** 主进程入口安装函数（app.whenReady 之后调用一次） */
export function installAppDatabase(): void {
  appDatabase.open()
}

/** 主进程退出前清理 */
export function uninstallAppDatabase(): void {
  appDatabase.close()
}

export type { AppMigration }
