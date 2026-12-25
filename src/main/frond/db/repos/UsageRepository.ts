/**
 * Frond · UsageRepository
 *
 * 取代 plan 中的 usageStore（之前没有 facade，Hub 一直用占位）。
 *
 * 表：
 * - frond_usage_records(module_id, used_at) — 最近使用
 * - frond_usage_favorites(module_id, created_at) — 收藏
 *
 * 设计：
 * - module_id 是字符串 id（见 constants/modules.ts MODULES.id）
 * - 没有 deleted_at：用户不能「删除最近使用」，只能新增/覆盖
 * - 收藏可 add / remove
 *
 * 业务接口：
 * - recordUse(moduleId)         记录一次使用（upsert by module_id，used_at 覆盖）
 * - getRecent(limit = 6)        拉最近使用的 module id 列表（按 used_at DESC）
 * - clearRecent()               清空最近使用
 * - addFavorite(moduleId)       加收藏
 * - removeFavorite(moduleId)    取消收藏
 * - isFavorite(moduleId)        是否已收藏
 * - getFavorites()              拉收藏的 module id 列表（按 created_at ASC）
 * - toggleFavorite(moduleId)    切换收藏状态（返回新状态）
 */

import type Database from 'better-sqlite3'
import { database } from '../database'
import { now } from '../repo'
import { log } from '../../services/LogService'

/** P-3 frecency 全类型后 file:/clip: 等高基数 key 无上限增长——总量护栏 */
const USAGE_ROWS_CAP = 4000
/** 每 N 次写入触发一次修剪（逐次修剪=每次都全表排序，没必要） */
const PRUNE_EVERY_N_WRITES = 64

export class UsageRepository {
  constructor(private readonly _db?: Database.Database) {}

  private get db(): Database.Database {
    return this._db ?? database.handle
  }

  recordUse(moduleId: string): void {
    this.db
      .prepare(
        `INSERT INTO frond_usage_records (module_id, used_at, use_count) VALUES (?, ?, 1)
         ON CONFLICT(module_id) DO UPDATE SET
           used_at = excluded.used_at,
           use_count = frond_usage_records.use_count + 1`
      )
      .run(moduleId, now())
    this.maybePrune()
    this.emitUsageChanged()
  }

  private writesSincePrune = 0

  private maybePrune(): void {
    this.writesSincePrune += 1
    if (this.writesSincePrune < PRUNE_EVERY_N_WRITES) return
    this.writesSincePrune = 0
    try {
      this.pruneUsageRows()
    } catch (e) {
      // 修剪是护栏不是关键路径：失败不影响本次记录
      log.debug('usage-repository', 'usage prune failed', e)
    }
  }

  /** 保留最近 keep 条（收藏 key 豁免——收藏的 frecency 数据不因修剪丢失） */
  pruneUsageRows(keep = USAGE_ROWS_CAP): void {
    this.db
      .prepare(
        `DELETE FROM frond_usage_records
         WHERE used_at < (
           SELECT used_at FROM frond_usage_records ORDER BY used_at DESC LIMIT 1 OFFSET ?
         )
         AND module_id NOT IN (SELECT module_id FROM frond_usage_favorites)`
      )
      .run(keep - 1)
  }

  /** 全量使用统计（渲染端排序自学习用）：moduleId → { useCount, usedAt } */
  getUsageStats(): Map<string, { useCount: number; usedAt: number }> {
    const rows = this.db
      .prepare(`SELECT module_id, used_at, use_count FROM frond_usage_records`)
      .all() as Array<{ module_id: string; used_at: number; use_count: number }>
    const map = new Map<string, { useCount: number; usedAt: number }>()
    for (const r of rows) {
      map.set(r.module_id, { useCount: r.use_count, usedAt: r.used_at })
    }
    return map
  }

  getRecent(limit = 6): string[] {
    const rows = this.db
      .prepare(`SELECT module_id FROM frond_usage_records ORDER BY used_at DESC LIMIT ?`)
      .all(limit) as Array<{ module_id: string }>
    return rows.map((r) => r.module_id)
  }

  clearRecent(): void {
    this.db.prepare(`DELETE FROM frond_usage_records`).run()
    this.emitUsageChanged()
  }

  addFavorite(moduleId: string): void {
    this.db
      .prepare(
        `INSERT INTO frond_usage_favorites (module_id, created_at) VALUES (?, ?)
         ON CONFLICT(module_id) DO NOTHING`
      )
      .run(moduleId, now())
    this.emitUsageChanged()
  }

  removeFavorite(moduleId: string): void {
    this.db.prepare(`DELETE FROM frond_usage_favorites WHERE module_id = ?`).run(moduleId)
    this.emitUsageChanged()
  }

  isFavorite(moduleId: string): boolean {
    const row = this.db
      .prepare(`SELECT 1 AS x FROM frond_usage_favorites WHERE module_id = ? LIMIT 1`)
      .get(moduleId) as { x: number } | undefined
    return !!row
  }

  /** 按收藏顺序返回（先收藏的在前面） */
  getFavorites(): string[] {
    const rows = this.db
      .prepare(`SELECT module_id FROM frond_usage_favorites ORDER BY created_at ASC`)
      .all() as Array<{ module_id: string }>
    return rows.map((r) => r.module_id)
  }

  toggleFavorite(moduleId: string): boolean {
    if (this.isFavorite(moduleId)) {
      this.removeFavorite(moduleId)
      this.emitUsageChanged()
      return false
    }
    this.addFavorite(moduleId)
    this.emitUsageChanged()
    return true
  }

  // ─── 变更事件（tray/dock 菜单按需重建用，替代盲轮询）───

  private usageListeners = new Set<() => void>()

  /** 订阅 usage 变更（recent/favorites 增删）；返回退订函数 */
  onUsageChanged(fn: () => void): () => void {
    this.usageListeners.add(fn)
    return () => {
      this.usageListeners.delete(fn)
    }
  }

  private emitUsageChanged(): void {
    for (const fn of this.usageListeners) {
      try {
        fn()
      } catch (e) {
        // 批 7b 空 catch 清账（原注释：* 监听者异常不影响写入方）
        log.debug('usage-repository', '* 监听者异常不影响写入方', e)
      }
    }
  }
}

export const usageRepository = new UsageRepository()
