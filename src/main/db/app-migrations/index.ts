import type Database from 'better-sqlite3'

/**
 * Leaf × Frond · 应用域迁移链（leaf-app.db）
 *
 * 规则：
 * - version 严格递增，只向后追加
 * - 所有 Frond 自有表统一 frond_ 前缀；全局偏好使用 app_pref_preferences
 * - 不引入 Frond 已下线的历史表（rec_* / ss_screenshots / photo_* / wall_* / music_* / om_* 等）
 */

export interface AppMigration {
  version: number
  name: string
  up(db: Database.Database): void
}

import { m001_frondBaseline } from './001_frond_baseline'
import { m002_frondCalendar } from './002_frond_calendar'

export const appMigrations: AppMigration[] = [m001_frondBaseline, m002_frondCalendar]
