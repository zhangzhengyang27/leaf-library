/**
 * 启动器结构化表单（FormInline）的字段校验与草稿归一化。
 * 与 UI 解耦，供单测覆盖；日期/时间一律按本地时区解析并拒绝 2 月 31 日这类溢出日期。
 */
export type InlineFormKind = 'snippet' | 'reminder' | 'note' | 'event' | 'quicklink'

export interface InlineFormKindMeta {
  id: InlineFormKind
  label: string
  hint: string
}

export const INLINE_FORM_KINDS: readonly InlineFormKindMeta[] = [
  { id: 'snippet', label: '片段', hint: '保存到代码片段库' },
  { id: 'reminder', label: '提醒', hint: '在指定日期时间提醒' },
  { id: 'note', label: '笔记', hint: '写入笔记列表' },
  { id: 'event', label: '日程', hint: '写入本地日历' },
  { id: 'quicklink', label: '快捷链接', hint: '追加到启动器快捷链接' }
]

export const EVENT_DURATIONS = [30, 60, 90, 120] as const

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 本地时区的今天（YYYY-MM-DD） */
export function todayLocalDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

/** 解析本地日期 + 时间；时间留空默认 09:00；非法日期（含 2 月 31 日）返回 null */
export function parseLocalDateTime(dateStr: string, timeStr: string): number | null {
  const dm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateStr.trim())
  if (!dm) return null
  const year = Number(dm[1])
  const month = Number(dm[2])
  const day = Number(dm[3])

  const trimmedTime = timeStr.trim()
  let hour = 9
  let minute = 0
  if (trimmedTime) {
    const tm = /^(\d{1,2}):(\d{2})$/.exec(trimmedTime)
    if (!tm) return null
    hour = Number(tm[1])
    minute = Number(tm[2])
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null

  const d = new Date(year, month - 1, day, hour, minute)
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute
  ) {
    return null
  }
  return d.getTime()
}

export type DraftResult<T> = { ok: true; value: T } | { ok: false; error: string }

export function normalizeSnippetDraft(
  name: string,
  content: string,
  trigger: string
): DraftResult<{ name: string; content: string; trigger?: string }> {
  const trimmedName = name.trim()
  const trimmedContent = content.trim()
  if (!trimmedName) return { ok: false, error: '请填写片段名称' }
  if (!trimmedContent) return { ok: false, error: '请填写片段内容' }
  const trimmedTrigger = trigger.trim()
  return {
    ok: true,
    value: {
      name: trimmedName,
      content: trimmedContent,
      ...(trimmedTrigger ? { trigger: trimmedTrigger } : {})
    }
  }
}

export function normalizeReminderDraft(
  title: string,
  notes: string,
  dateStr: string,
  timeStr: string
): DraftResult<{ title: string; notes: string; remindAt: number | null }> {
  const trimmedTitle = title.trim()
  if (!trimmedTitle) return { ok: false, error: '请填写提醒标题' }
  const trimmedDate = dateStr.trim()
  let remindAt: number | null = null
  if (trimmedDate) {
    remindAt = parseLocalDateTime(trimmedDate, timeStr)
    if (remindAt === null) return { ok: false, error: '提醒日期或时间格式无效' }
  } else if (timeStr.trim()) {
    return { ok: false, error: '填写提醒时间前请先选择日期' }
  }
  return { ok: true, value: { title: trimmedTitle, notes: notes.trim(), remindAt } }
}

export function normalizeNoteDraft(
  title: string,
  content: string
): DraftResult<{ title: string; content: string }> {
  const trimmedTitle = title.trim()
  const trimmedContent = content.trim()
  if (!trimmedTitle && !trimmedContent) return { ok: false, error: '请填写笔记标题或内容' }
  return { ok: true, value: { title: trimmedTitle, content: trimmedContent } }
}

export function normalizeEventDraft(
  title: string,
  dateStr: string,
  timeStr: string,
  durationMinutes: number
): DraftResult<{ title: string; startMs: number; endMs: number }> {
  const trimmedTitle = title.trim()
  if (!trimmedTitle) return { ok: false, error: '请填写日程标题' }
  if (!dateStr.trim()) return { ok: false, error: '请选择日程日期' }
  if (!Number.isFinite(durationMinutes) || durationMinutes < 15 || durationMinutes > 720) {
    return { ok: false, error: '日程时长需在 15–720 分钟之间' }
  }
  const startMs = parseLocalDateTime(dateStr, timeStr)
  if (startMs === null) return { ok: false, error: '日程日期或时间格式无效' }
  const endMs = startMs + Math.round(durationMinutes) * 60_000
  return { ok: true, value: { title: trimmedTitle, startMs, endMs } }
}

/** 分钟数转为「1 小时 30 分钟」这类时长文案 */
export function formatDurationLabel(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h > 0 && m > 0) return `${h} 小时 ${m} 分钟`
  if (h > 0) return `${h} 小时`
  return `${m} 分钟`
}
