import { NotificationService } from './NotificationService'
import { prefRepository } from '../db/repos/PrefRepository'
import { database } from '../db/database'
import { log } from './LogService'

/**
 * H-10：月度数据库自动体检。
 *
 * - 打开应用 60s 后跑一次 `quick_check`（不抢启动 IO），之后每 6h 复查一次“是否满 30 天”；
 * - 上次体检时间/结果落 pref，库体检面板可读；
 * - 失败只通知 + 写日志，不自动改库；修复走启动恢复向导或库体检页。
 */
export const AUTO_CHECK_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000
const RECHECK_MS = 6 * 60 * 60 * 1000
const START_DELAY_MS = 60 * 1000
const PREF_LAST_AT = 'db:lastAutoCheckAt'
const PREF_LAST_OK = 'db:lastAutoCheckOk'

export interface DbAutoCheckStatus {
  lastAt: number | null
  ok: boolean | null
  intervalDays: number
}

export interface DbAutoCheckResult extends DbAutoCheckStatus {
  ran: boolean
  error?: string
}

export class DatabaseHealthService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private interval: ReturnType<typeof setInterval> | null = null

  start(): void {
    if (this.timer || this.interval) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.runIfDue()
      this.interval = setInterval(() => this.runIfDue(), RECHECK_MS)
      this.interval.unref?.()
    }, START_DELAY_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.interval) clearInterval(this.interval)
    this.timer = null
    this.interval = null
  }

  getStatus(): DbAutoCheckStatus {
    let lastAt: number | null = null
    let ok: boolean | null = null
    try {
      const raw = prefRepository.get(PREF_LAST_AT)
      if (raw) lastAt = Number(raw)
      const flag = prefRepository.get(PREF_LAST_OK)
      if (flag === '1') ok = true
      else if (flag === '0') ok = false
    } catch {
      // DB 未就绪：返回从未
    }
    return { lastAt, ok, intervalDays: 30 }
  }

  runIfDue(now = Date.now()): DbAutoCheckResult {
    const status = this.getStatus()
    if (status.lastAt && now - status.lastAt < AUTO_CHECK_INTERVAL_MS) {
      return { ...status, ran: false }
    }
    return this.runCheck(now)
  }

  runCheck(now = Date.now()): DbAutoCheckResult {
    try {
      const db = database.handle
      const quick = db.pragma('quick_check') as Array<{ quick_check: string }>
      const ok = quick.every((r) => r.quick_check === 'ok')
      try {
        prefRepository.set(PREF_LAST_AT, String(now))
        prefRepository.set(PREF_LAST_OK, ok ? '1' : '0')
      } catch (e) {
        log.warn('dbHealth', `save auto-check pref failed: ${(e as Error).message}`)
      }
      if (ok) {
        log.info('dbHealth', 'monthly quick_check passed')
      } else {
        const detail = quick
          .map((r) => r.quick_check)
          .join('; ')
          .slice(0, 500)
        log.error('dbHealth', `monthly quick_check failed: ${detail}`)
        try {
          NotificationService.getInstance().showError(
            '数据库体检未通过',
            '启动时会提供备份恢复入口；也可以打开库体检查看详情并先导出备份。'
          )
        } catch {
          // 通知在 app ready 前可能不可用
        }
      }
      return { lastAt: now, ok, intervalDays: 30, ran: true }
    } catch (e) {
      const message = (e as Error).message
      log.error('dbHealth', `monthly quick_check errored: ${message}`)
      return {
        ...this.getStatus(),
        ran: true,
        error: message
      }
    }
  }
}

export const databaseHealthService = new DatabaseHealthService()
