/**
 * Leaf · Repository 公共工具
 *
 * 约定：
 * - 所有 repository 拿 `database.handle`（确保 app 已 ready）
 * - write 路径都用 prepared statement + 单条事务
 * - error 必须抛，service 层负责兜底（IPC wrapper 转）
 * - 业务表默认过滤 `deleted_at IS NULL`
 */

import type Database from 'better-sqlite3'

/** 业务表公共字段（软删除 + 时间戳） */
export interface SoftRow {
  id: string
  created_at: number
  updated_at: number
  deleted_at: number | null
}

/** Repository 共享的 stmt 缓存接口，按需继承 */
export interface StmtCache {
  [key: string]: Database.Statement
}

/** 把 unix ms 时间戳标准化为「现在」 */
export function now(): number {
  return Date.now()
}

/**
 * IN (...) 参数分块。SQLite 默认 SQLITE_MAX_VARIABLE_NUMBER = 32766，
 * 一条绑定几万个 id 会直接抛 "Too many parameters"（10 万级库全量路径必踩）。
 * 取 900：远低于上限且可读。
 */
export function chunkIds<T>(ids: T[], size = 900): T[][] {
  const out: T[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}
