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
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appDatabase } from '../../db/appDatabase'
import { backupDatabase } from '../../db/backup'
import { log } from '../../services/LogService'
import { decryptText } from '../utils/crypto'
import { compareSemver } from '@shared/frond/pluginProtocol'
import { ClipboardHistoryStore } from './ClipboardHistoryService'
import { pluginRegistryService } from './PluginRegistryService'
import type {
  FrondImportConflictPolicy,
  FrondImportOptions,
  FrondImportProgress,
  FrondImportReport,
  FrondImportTableReport
} from '@shared/frond/types'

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
      'leaf-desktop',
      'Leaf',
      'leaf-frond'
    ]) {
      const root = join(appData, dir)
      candidates.add(join(root, 'frond.db'))
      // 旧品牌（Leaf）目录在未启动过改名迁移前可能仍叫 leaf.db
      if (dir === 'leaf-desktop' || dir === 'Leaf') candidates.add(join(root, 'leaf.db'))
    }
  } catch {
    /* ignore */
  }
  return [...candidates].filter((p) => existsSync(p))
}

const ENC_PREFIX = 'enc:'

function readLegacyKey(sourceDir: string): Buffer | null {
  for (const name of ['.frond-key', '.leaf-key']) {
    const keyPath = join(sourceDir, name)
    if (!existsSync(keyPath)) continue
    try {
      const hex = readFileSync(keyPath, 'utf8').trim()
      if (!/^[0-9a-fA-F]{64}$/.test(hex)) continue
      return Buffer.from(hex, 'hex')
    } catch {
      /* try next */
    }
  }
  return null
}

function readJsonFileSafe(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    return null
  }
}

/** 读取旧 Frond 启动器插件索引里的启停状态与来源（容错） */
function readLegacyPluginState(legacyRoot: string): Map<string, { enabled: boolean }> {
  const states = new Map<string, { enabled: boolean }>()
  const raw = readJsonFileSafe(join(legacyRoot, 'installed.json'))
  if (!Array.isArray(raw)) return states
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const id = (item as { id?: unknown }).id
    if (typeof id !== 'string' || !id) continue
    states.set(id, { enabled: (item as { enabled?: unknown }).enabled !== false })
  }
  return states
}

/** 读取随包内置插件 id → version（失败时返回空 Map，不阻塞导入） */
function readBundledPluginVersions(): Map<string, string> {
  const map = new Map<string, string>()
  try {
    const root = pluginRegistryService.resolveBundledRoot()
    if (!root || !existsSync(root)) return map
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const manifest = readJsonFileSafe(join(root, entry.name, 'plugin.json')) as {
        id?: unknown
        version?: unknown
      } | null
      if (typeof manifest?.id === 'string') {
        map.set(manifest.id, typeof manifest.version === 'string' ? manifest.version : '')
      }
    }
  } catch {
    /* ignore */
  }
  return map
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
    const dryRun = options.dryRun === true
    const conflictPolicy: FrondImportConflictPolicy =
      options.conflictPolicy === 'overwrite' ? 'overwrite' : 'skip'
    const emit = (progress: FrondImportProgress): void => {
      try {
        options.onProgress?.(progress)
      } catch {
        /* 进度回调失败不影响导入 */
      }
    }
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

    // 导入前强制快照（仅真实导入；写库失败会由事务整体回滚，快照用于人工恢复）
    let backupPath: string | undefined
    if (!dryRun) {
      emit({ phase: 'backup', message: '正在备份当前应用域数据库…' })
      try {
        const result = backupDatabase({
          dbPath: targetPath,
          userDataDir: app.getPath('userData'),
          force: true,
          label: 'pre-frond-import'
        })
        if (!result.created) {
          throw new Error('备份未创建')
        }
        backupPath = result.path
      } catch (error) {
        log.warn('frond-import', 'pre-import backup failed', error)
        throw new FrondImportError(
          `导入前备份当前应用域数据库失败，已中止导入：${(error as Error).message}`,
          'backup_failed'
        )
      }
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
        // 偏好：skip=只补缺；overwrite=以旧库为准覆盖同名 key
        emit({ phase: 'preferences', message: '正在导入应用偏好…' })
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
            conflictPolicy === 'overwrite'
              ? `INSERT OR REPLACE INTO app_pref_preferences (key, value, updated_at) VALUES (?, ?, ?)`
              : `INSERT OR IGNORE INTO app_pref_preferences (key, value, updated_at) VALUES (?, ?, ?)`
          )
          for (const row of rows) {
            if (typeof row.key !== 'string' || typeof row.value !== 'string') continue
            if (conflictPolicy === 'skip' && targetKeys.has(row.key)) continue
            ins.run(
              row.key,
              row.value,
              typeof row.updated_at === 'number' ? row.updated_at : Date.now()
            )
            prefImported += 1
          }
        }

        for (let index = 0; index < TABLE_MAPPINGS.length; index += 1) {
          const mapping = TABLE_MAPPINGS[index]!
          emit({
            phase: 'tables',
            message: `正在导入 ${mapping.source} → ${mapping.target}`,
            current: index,
            total: TABLE_MAPPINGS.length
          })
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
          if (existing > 0 && conflictPolicy === 'skip') {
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
          // overwrite 使用 INSERT OR REPLACE 只覆盖主键相同的记录，保留 Leaf 新建的非冲突数据
          const insertSql =
            conflictPolicy === 'overwrite'
              ? `INSERT OR REPLACE INTO ${quoteIdent(mapping.target)} (${colSql}) VALUES (${placeholders})`
              : `INSERT OR IGNORE INTO ${quoteIdent(mapping.target)} (${colSql}) VALUES (${placeholders})`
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

      // ── 剪贴板历史文件迁移（源库同目录 clipboard-history/index.json + .frond-key / .leaf-key）──
      emit({ phase: 'clipboard', message: '正在迁移剪贴板历史…' })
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

      // ── 旧启动器插件目录迁移（源库同目录 launcher-plugins/）──
      emit({ phase: 'plugins', message: '正在迁移启动器插件…' })
      let pluginsMigrated = 0
      let pluginsSkipped = 0
      const legacyPluginsRoot = join(dirname(sourcePath), 'launcher-plugins')
      if (existsSync(legacyPluginsRoot)) {
        const legacyStates = readLegacyPluginState(legacyPluginsRoot)
        const builtinVersions = readBundledPluginVersions()
        let currentRoot = ''
        try {
          if (!dryRun) pluginRegistryService.list(true)
          currentRoot = pluginRegistryService.resolveRoot()
        } catch (error) {
          warnings.push(`启动器插件目录初始化失败：${(error as Error).message}`)
        }
        if (currentRoot) {
          let entries: string[] = []
          try {
            entries = readdirSync(legacyPluginsRoot, { withFileTypes: true })
              .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
              .map((e) => e.name)
              .sort()
          } catch (error) {
            warnings.push(`读取旧启动器插件目录失败：${(error as Error).message}`)
          }
          for (const name of entries) {
            const dir = join(legacyPluginsRoot, name)
            const manifest = readJsonFileSafe(join(dir, 'plugin.json')) as {
              id?: unknown
              version?: unknown
            } | null
            const id = typeof manifest?.id === 'string' ? manifest.id.trim() : ''
            if (!id) {
              warnings.push(`旧插件目录 ${name} 缺少有效 plugin.json，已跳过`)
              pluginsSkipped += 1
              continue
            }
            // 随包内置插件（同 id 且旧版本不高于随包版本）由内置插件同步负责，不重复导入为本地插件
            const bundledVersion = builtinVersions.get(id)
            if (bundledVersion !== undefined) {
              const legacyVersion = typeof manifest?.version === 'string' ? manifest.version : ''
              if (!legacyVersion || compareSemver(legacyVersion, bundledVersion) <= 0) {
                pluginsSkipped += 1
                continue
              }
            }
            if (dryRun) {
              if (conflictPolicy === 'skip' && existsSync(join(currentRoot, id))) {
                pluginsSkipped += 1
                continue
              }
              pluginsMigrated += 1
              continue
            }
            try {
              const existing = pluginRegistryService.get(id)
              if (existing && conflictPolicy === 'skip') {
                pluginsSkipped += 1
                continue
              }
              const res = pluginRegistryService.importFromDir(dir, 'local')
              if (!res.ok) {
                warnings.push(`插件 ${id} 迁移失败：${res.error ?? '未知错误'}`)
                pluginsSkipped += 1
                continue
              }
              pluginsMigrated += 1
              if (legacyStates.get(id)?.enabled === false) {
                pluginRegistryService.setEnabled(id, false)
              }
            } catch (error) {
              warnings.push(`插件 ${id} 迁移失败：${(error as Error).message}`)
              pluginsSkipped += 1
            }
          }
        }
      }

      emit({ phase: 'done', message: '导入完成' })
      return {
        ok: true,
        sourcePath,
        backupPath,
        conflictPolicy,
        tables,
        preferences: summary.preferences,
        totalRows: summary.totalRows,
        clipboardEntries,
        plugins: pluginsMigrated,
        pluginsSkipped,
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
