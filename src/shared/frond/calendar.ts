/**
 * Leaf × Frond · 日历共享类型与纯逻辑（可单测，不依赖 Electron）
 *
 * - 会议链接识别（对齐 Raycast 常用服务商子集：Zoom / Teams / Meet / Webex 等）
 * - 自动入会判定（会议开始后 1 分钟追认窗口，只判定不执行）
 * - 月视图网格计算与输入校验
 */

export type MeetingProvider =
  | 'zoom'
  | 'teams'
  | 'meet'
  | 'webex'
  | 'facetime'
  | 'whereby'
  | 'jitsi'
  | 'skype'
  | 'generic'

export interface MeetingLink {
  url: string
  provider: MeetingProvider
}

export type CalendarAuth = 'authorized' | 'denied' | 'notDetermined' | 'unsupported'
export type CalendarProvider = 'local' | 'system'

export interface CalendarEvent {
  id: string
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  notes: string
  url: string
  provider: CalendarProvider
  meeting: MeetingLink | null
}

export interface CalendarEventInput {
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  notes: string
  url: string
}

export interface CalendarStatus {
  auth: CalendarAuth
  systemSupported: boolean
  autoJoinEnabled: boolean
}

export interface CalendarNextResult {
  auth: CalendarAuth
  next: CalendarEvent | null
}

export interface CalendarRangeResult {
  auth: CalendarAuth
  events: CalendarEvent[]
}

const PROVIDERS: Array<{ provider: MeetingProvider; re: RegExp }> = [
  { provider: 'zoom', re: /(?:zoom\.us\/|zoommtg:\/?\/?)/i },
  { provider: 'teams', re: /teams\.microsoft\.com\/|teams\.live\.com\//i },
  { provider: 'meet', re: /meet\.google\.com\//i },
  { provider: 'webex', re: /(?:webex\.com\/|\.webex\.com\/)/i },
  { provider: 'facetime', re: /facetimeapple\.com\/|facetime:\/?\/?/i },
  { provider: 'whereby', re: /whereby\.com\//i },
  { provider: 'jitsi', re: /meet\.jit\.si\//i },
  { provider: 'skype', re: /skype:\/?\/?/i }
]

const URL_RE = /(?:https?:\/\/|zoommtg:\/\/)[^\s<>"'）)】】]+/g

/** 从事件字段提取会议链接；字段优先级 URL > 位置 > 备注（同 Raycast） */
export function extractMeetingLink(fields: {
  url?: string | null
  location?: string | null
  notes?: string | null
}): MeetingLink | null {
  const haystacks = [fields.url, fields.location, fields.notes]
  for (const haystack of haystacks) {
    if (!haystack) continue
    const urls = haystack.match(URL_RE)
    if (!urls) continue
    for (const raw of urls) {
      const url = raw.replace(/[.,;:!?'"]+$/g, '')
      for (const { provider, re } of PROVIDERS) {
        if (re.test(url)) return { url, provider }
      }
    }
  }
  for (const haystack of haystacks) {
    if (!haystack) continue
    const urls = haystack.match(/https?:\/\/[^\s<>"'）)】】]+/g)
    if (urls && urls.length > 0) {
      return { url: urls[0]!.replace(/[.,;:!?'"]+$/g, ''), provider: 'generic' }
    }
  }
  return null
}

export const AUTO_JOIN_WINDOW_MS = 60_000

export interface AutoJoinEvent {
  title: string
  startMs: number
  meetingUrl: string | null
}

export function autoJoinKey(event: AutoJoinEvent): string {
  return `${event.startMs}:${event.title}`
}

export function autoJoinDue(
  event: AutoJoinEvent,
  now: number,
  joinedKeys: ReadonlySet<string>
): boolean {
  if (!event.meetingUrl) return false
  if (joinedKeys.has(autoJoinKey(event))) return false
  return now >= event.startMs && now <= event.startMs + AUTO_JOIN_WINDOW_MS
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizeCalendarInput(
  raw: unknown
): { ok: true; value: CalendarEventInput } | { ok: false; error: string } {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const title = cleanText(o.title, 200)
  if (!title) return { ok: false, error: '标题不能为空' }
  const startMs = typeof o.startMs === 'number' && Number.isFinite(o.startMs) ? Math.round(o.startMs) : 0
  const endMs = typeof o.endMs === 'number' && Number.isFinite(o.endMs) ? Math.round(o.endMs) : 0
  if (!startMs || !endMs) return { ok: false, error: '开始和结束时间不能为空' }
  if (endMs <= startMs) return { ok: false, error: '结束时间必须晚于开始时间' }
  if (endMs - startMs > 366 * 24 * 60 * 60_000) {
    return { ok: false, error: '单个日程时长不能超过 366 天' }
  }
  return {
    ok: true,
    value: {
      title,
      startMs,
      endMs,
      isAllDay: o.isAllDay === true,
      location: cleanText(o.location, 300),
      notes: cleanText(o.notes, 5000),
      url: cleanText(o.url, 1000)
    }
  }
}

export interface MonthGridCell {
  /** 本地日期 YYYY-MM-DD */
  dateKey: string
  day: number
  inMonth: boolean
  isToday: boolean
}

function localDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 月视图网格（周一起始，固定 6 行 42 天） */
export function buildMonthGrid(
  year: number,
  monthIndex: number,
  today: Date = new Date()
): MonthGridCell[] {
  const first = new Date(year, monthIndex, 1)
  const weekday = (first.getDay() + 6) % 7 // 周一 = 0
  const start = new Date(year, monthIndex, 1 - weekday)
  const todayKey = localDateKey(today)
  const cells: MonthGridCell[] = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    const key = localDateKey(d)
    cells.push({
      dateKey: key,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      isToday: key === todayKey
    })
  }
  return cells
}

/** 某本地日期所在自然月的 [startMs, endMs) 毫秒范围 */
export function monthRangeMs(year: number, monthIndex: number): { fromMs: number; toMs: number } {
  return {
    fromMs: new Date(year, monthIndex, 1).getTime(),
    toMs: new Date(year, monthIndex + 1, 1).getTime()
  }
}