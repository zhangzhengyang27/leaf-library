/**
 * 旧 Frond 数据导入器（frond.db → leaf-app.db）
 *
 * 设计原则：
 * - 只读打开旧库，不改动旧文件；源库损坏/不存在给出明确原因
 * - 目标表已有数据时整表跳过（幂等，避免重复导入把用户新数据冲掉或翻倍）
 * - 偏好按 key INSERT OR IGNORE：只补缺，不覆盖 Leaf 里已改过的设置
 * - 整批写入在单个事务里，失败整体回滚；导入前强制做一次应用域数据库快照
 * - 不导入 FTS 影子表/已废弃历史表（frond_notes_fts / frond_reminders_fts 由目标触发器重建）
 */
import { app } from 'electron'
import Database from 'better-sqlite3'
import { createDecipheriv } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appDatabase } from '../../db/appDatabase'
import { backupDatabase } from '../../db/backup'
import { log } from '../../services/LogService'
import { decryptText } from '../utils/crypto'
import { ClipboardHistoryStore } from './ClipboardHistoryService'
import type { FrondImportReport, FrondImportTableReport } from '@shared/frond/types'

interface TableMapping {
  source: string
  target: string
  /** 主键列，用于去重保护（目标已有行时整表跳过，这里只用于统计） */
  key?: string
}

const TABLE_MAPPINGS: TableMapping[] = [
  { source: 'tag_tags', target: 'frond_tag_tags', key: 'id' },
  { source: 'folder_folders', target: 'frond_folder_folders', key: 'id' },
  { source: 'snip_snippets', target: 'frond_snip_snippets', key: 'id' },
  { source: 'snip_snippet_contents', target: 'frond_snip_snippet_contents', key: 'id' },
  { source: 'snip_tags', target: 'frond_snip_tags' },
  { source: 'pom_projects', target: 'frond_pom_projects', key: 'id' },
  { source: 'pom_tasks', target: 'frond_pom_tasks', key: 'id' },
  { source: 'pom_pomodoros', target: 'frond_pom_pomodoros', key: 'id' },
  { source: 'note_folders', target: 'frond_note_folders', key: 'id' },
  { source: 'notes', target: 'frond_notes', key: 'id' },
  { source: 'reminders', target: 'frond_reminders', key: 'id' },
  { source: 'usage_records', target: 'frond_usage_records', key: 'module_id' },
  { source: 'usage_favorites', target: 'frond_usage_favorites', key: 'module_id' },
  { source: 'launcher_docs', target: 'frond_launcher_docs', key: 'doc_id' },
  { source: 'launcher_link_previews', target: 'frond_launcher_link_previews', key: 'url' },
  { source: 'shot_index', target: 'frond_shot_index', key: 'file_path' },
  { source: 'sync_state', target: 'frond_sync_state' },
  { source: 'metrics_events', target: 'frond_metrics_events' },
  { source: 'log_entries', target: 'frond_log_entries' }
]

export interface FrondImportOptions {
  sourcePath?: string
  /** 由调用方显式传入已打开/已校验的源库路径时使用；缺省自动探测 */
  dryRun?: boolean
}

/** 探测旧 Frond 数据库候选位置（存在才返回，按优先级排序） */
export function findFrondLegacyCandidates(): string[] {
  const candidates = new Set<string>()
  try {
    candidates.add(join(app.getPath('userData'), 'frond.db'))
  } catch {
    /* ignore */
  }
  try {
    const appData = app.getPath('appData')
    for (const dir of [
      'frond',
      'Frond',
      'frond-desktop',
      'Frond-Desktop',
      'frond-desktop-app',
      'leaf-frond'
    ]) {
      candidates.add(join(appData, dir, 'frond.db'))
    }
  } catch {
    /* ignore */
  }
  return [...candidates].filter((p) => existsSync(p))
}

const ENC_PREFIX = 'enc:'

function readLegacyKey(sourceDir: string): Buffer | null {
  const keyPath = join(sourceDir, '.frond-key')
  if (!existsSync(keyPath)) return null
  try {
    const hex = readFileSync(keyPath, 'utf8').trim()
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null
    return Buffer.from(hex, 'hex')
  } catch {
    return null
  }
}

function decryptLegacyClipboardText(value: string, legacyKey: Buffer | null): string {
  if (!value.startsWith(ENC_PREFIX)) return value
  if (legacyKey) {
    try {
      const raw = Buffer.from(value.slice(ENC_PREFIX.length), 'base64')
      if (raw.length < 28) return ''
      const iv = raw.subarray(0, 12)
      const tag = raw.subarray(12, 28)
      const encrypted = raw.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', legacyKey, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
    } catch {
      return ''
    }
  }
  // 没有独立旧密钥文件时，尝试当前密钥（旧版与 Leaf 同 userData 目录的兼容情形）
  try {
    return decryptText(value)
  } catch {
    return ''
  }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

function columnsOf(db: Database.Database, table: string): string[] {
  const rows = db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
    name: string
  }>
  return rows.map((r) => r.name)
}

function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { x: number } | undefined
  return !!row
}

function countRows(db: Database.Database, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`).get() as {
    n: number
  }
  return row.n
}

class FrondImportError extends Error {
  constructor(
    message: string,
    readonly skippedReason?: string
  ) {
    super(message)
    this.name = 'FrondImportError'
  }
}

export class FrondImportService {
  /**
   * 执行导入。`options.sourcePath` 为空时自动探测（唯一候选直接用，多个候选报错让用户选择）。
   */
  run(options: FrondImportOptions = {}): FrondImportReport {
    const startedAt = Date.now()
    let sourcePath = options.sourcePath?.trim()
    if (!sourcePath) {
      const candidates = findFrondLegacyCandidates()
      if (candidates.length === 1) sourcePath = candidates[0]
      else if (candidates.length === 0) {
        throw new FrondImportError(
          '未找到旧版 Frond 数据库（frond.db），请手动选择文件',
          'source_not_found'
        )
      } else {
        throw new FrondImportError(
          `发现多个旧版 Frond 数据库候选，请手动选择：${candidates.join('；')}`,
          'ambiguous_source'
        )
      }
    }
    if (!existsSync(sourcePath)) {
      throw new FrondImportError(`源数据库不存在：${sourcePath}`, 'source_not_found')
    }

    const target = appDatabase.handle
    const targetPath = appDatabase.resolvePath()

    // 导入前强制快照（即使后续事务回滚，也有一份可人工恢复的副本）
    let backupPath: string | undefined
    try {
      const result = backupDatabase({
        dbPath: targetPath,
        userDataDir: app.getPath('userData'),
        force: true,
        label: 'pre-frond-import'
      })
      if (result.created) backupPath = result.path
    } catch (error) {
      log.warn('frond-import', 'pre-import backup failed', error)
    }

    let legacy: Database.Database
    try {
      legacy = new Database(sourcePath, { readonly: true, fileMustExist: true })
    } catch (error) {
      throw new FrondImportError(
        `无法以只读方式打开旧版 Frond 数据库：${(error as Error).message}`,
        'open_failed'
      )
    }

    try {
      const quick = legacy.pragma('quick_check', { simple: true })
      if (quick !== 'ok') {
        throw new FrondImportError(`源数据库完整性检查失败：${String(quick)}`, 'corrupt_source')
      }

      const tables: FrondImportTableReport[] = []
      let prefImported = 0

      const doImport = (): void => {
        // 偏好：只补缺
        const prefSource = 'pref_preferences'
        if (tableExists(legacy, prefSource)) {
          const targetKeys = new Set(
            (
              target.prepare('SELECT key FROM app_pref_preferences').all() as Array<{ key: string }>
            ).map((r) => r.key)
          )
          const rows = legacy
            .prepare(`SELECT key, value, updated_at FROM ${quoteIdent(prefSource)}`)
            .all() as Array<{ key: string; value: string; updated_at?: number }>
          const ins = target.prepare(
            `INSERT OR IGNORE INTO app_pref_preferences (key, value, updated_at) VALUES (?, ?, ?)`
          )
          for (const row of rows) {
            if (typeof row.key !== 'string' || typeof row.value !== 'string') continue
            if (targetKeys.has(row.key)) continue
            ins.run(
              row.key,
              row.value,
              typeof row.updated_at === 'number' ? row.updated_at : Date.now()
            )
            prefImported += 1
          }
        }

        for (const mapping of TABLE_MAPPINGS) {
          if (!tableExists(legacy, mapping.source)) {
            tables.push({
              sourceTable: mapping.source,
              targetTable: mapping.target,
              total: 0,
              imported: 0,
              skipped: 0
            })
            continue
          }
          const total = countRows(legacy, mapping.source)
          const existing = countRows(target, mapping.target)
          if (existing > 0) {
            tables.push({
              sourceTable: mapping.source,
              targetTable: mapping.target,
              total,
              imported: 0,
              skipped: total
            })
            continue
          }
          if (total === 0) {
            tables.push({
              sourceTable: mapping.source,
              targetTable: mapping.target,
              total: 0,
              imported: 0,
              skipped: 0
            })
            continue
          }

          const sourceCols = columnsOf(legacy, mapping.source)
          const targetCols = new Set(columnsOf(target, mapping.target))
          const cols = sourceCols.filter((c) => targetCols.has(c))
          if (cols.length === 0) {
            tables.push({
              sourceTable: mapping.source,
              targetTable: mapping.target,
              total,
              imported: 0,
              skipped: total
            })
            continue
          }

          const colSql = cols.map(quoteIdent).join(', ')
          const placeholders = cols.map(() => '?').join(', ')
          const selectSql = `SELECT ${colSql} FROM ${quoteIdent(mapping.source)}`
          const insertSql = `INSERT OR IGNORE INTO ${quoteIdent(mapping.target)} (${colSql}) VALUES (${placeholders})`
          const readStmt = legacy.prepare(selectSql)
          const writeStmt = target.prepare(insertSql)
          let imported = 0
          let skipped = 0
          for (const row of readStmt.iterate() as Iterable<Record<string, unknown>>) {
            try {
              const values = cols.map((c) => row[c] ?? null)
              const info = writeStmt.run(...values)
              if (info.changes > 0) imported += 1
              else skipped += 1
            } catch (error) {
              log.warn('frond-import', `row insert failed in ${mapping.source}`, error)
              skipped += 1
            }
          }
          tables.push({
            sourceTable: mapping.source,
            targetTable: mapping.target,
            total,
            imported,
            skipped
          })
          log.info(
            'frond-import',
            `${mapping.source} → ${mapping.target}: ${imported}/${total} imported, ${skipped} skipped`
          )
        }
      }

      const summary = {
        preferences: 0,
        totalRows: 0
      }
      if (options.dryRun) {
        // 试运行只做表存在性与数量统计，不写库
        for (const mapping of TABLE_MAPPINGS) {
          const exists = tableExists(legacy, mapping.source)
          const total = exists ? countRows(legacy, mapping.source) : 0
          tables.push({
            sourceTable: mapping.source,
            targetTable: mapping.target,
            total,
            imported: 0,
            skipped: total
          })
          summary.totalRows += total
        }
        if (tableExists(legacy, 'pref_preferences')) {
          summary.preferences = countRows(legacy, 'pref_preferences')
        }
      } else {
        target.transaction(() => {
          doImport()
        })()
        summary.preferences = prefImported
      }

      for (const t of tables) summary.totalRows += t.imported

      // ── 剪贴板历史文件迁移（源库同目录 clipboard-history/index.json + .frond-key）──
      let clipboardEntries = 0
      const warnings: string[] = []
      try {
        const clipboardIndex = join(dirname(sourcePath), 'clipboard-history', 'index.json')
        if (existsSync(clipboardIndex)) {
          const parsed: unknown = JSON.parse(readFileSync(clipboardIndex, 'utf8'))
          if (Array.isArray(parsed)) {
            const legacyKey = readLegacyKey(dirname(sourcePath))
            let decryptedFailed = 0
            const candidates: Array<{ text: string; pinned: boolean; createdAt: number }> = []
            for (const raw of parsed as Array<Record<string, unknown>>) {
              if (!raw || typeof raw !== 'object') continue
              if (raw.kind !== 'text' && raw.kind !== 'link') continue
              if (typeof raw.text !== 'string') continue
              const text = decryptLegacyClipboardText(raw.text, legacyKey).trim()
              if (!text) {
                if (raw.text.startsWith(ENC_PREFIX)) decryptedFailed += 1
                continue
              }
              candidates.push({
                text,
                pinned: raw.pinned === true,
                createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now()
              })
            }
            if (decryptedFailed > 0) {
              warnings.push(
                `剪贴板历史有 ${decryptedFailed} 条因缺少旧密钥（.frond-key）无法解密，已跳过`
              )
            }
            if (options.dryRun) {
              clipboardEntries = candidates.length
            } else {
              const store = new ClipboardHistoryStore({
                dir: join(app.getPath('userData'), 'clipboard-history')
              })
              clipboardEntries = store.importEntries(candidates)
            }
          } else {
            warnings.push('剪贴板历史格式无法识别，已跳过')
          }
        }
      } catch (error) {
        log.warn('frond-import', 'clipboard history migration failed', error)
        warnings.push(`剪贴板历史迁移失败：${(error as Error).message}`)
      }

      return {
        ok: true,
        sourcePath,
        backupPath,
        tables,
        preferences: summary.preferences,
        totalRows: summary.totalRows,
        clipboardEntries,
        warnings,
        durationMs: Date.now() - startedAt
      }
    } catch (error) {
      if (error instanceof FrondImportError) throw error
      throw new FrondImportError(
        `导入旧版 Frond 数据失败，已回滚：${(error as Error).message}`,
        'import_failed'
      )
    } finally {
      try {
        legacy.close()
      } catch {
        /* ignore */
      }
    }
  }
}

export const frondImportService = new FrondImportService()
