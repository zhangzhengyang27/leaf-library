/**
 * 提醒调度器：轮询 frond_reminders 中到点未通知的提醒并发送系统通知。
 *
 * - 每 30 秒扫描一次，应用启动后延迟 3 秒首次扫描
 * - 仅处理未完成、未删除、remindAt <= now 且 notifiedAt 为空（或 remindAt 被改到未来后重置）
 * - 通知失败只记日志，不影响主进程
 */
import { Notification } from 'electron'
import { reminderRepository } from '../db/repos/ReminderRepository'
import { log } from './LogService'

const POLL_INTERVAL_MS = 30_000
const STARTUP_DELAY_MS = 3_000

let timer: ReturnType<typeof setInterval> | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null

export function tickReminders(nowMs: number = Date.now()): number {
  let fired = 0
  try {
    const due = reminderRepository.list({
      isCompleted: false,
      isDeleted: false,
      dueBefore: nowMs
    })
    for (const reminder of due) {
      if (reminder.remindAt === null || reminder.remindAt === undefined) continue
      if (reminder.remindAt > nowMs) continue
      if (reminder.notifiedAt !== null && reminder.notifiedAt !== undefined) continue
      try {
        if (Notification.isSupported()) {
          const body = reminder.notes?.trim() || '提醒时间到了'
          new Notification({ title: `提醒：${reminder.title}`, body }).show()
        }
      } catch (error) {
        log.warn('frond-reminder', 'show notification failed', error)
      }
      reminderRepository.markNotified(reminder.id)
      fired += 1
    }
  } catch (error) {
    log.warn('frond-reminder', 'tick failed', error)
  }
  return fired
}

export function initFrondReminderScheduler(): void {
  if (timer) return
  startupTimer = setTimeout(() => {
    startupTimer = null
    tickReminders()
  }, STARTUP_DELAY_MS)
  timer = setInterval(() => tickReminders(), POLL_INTERVAL_MS)
}

export function disposeFrondReminderScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}
