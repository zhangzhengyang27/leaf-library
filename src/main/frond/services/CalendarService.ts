/**
 * Leaf × Frond · CalendarService
 *
 * 双 Provider 模型：
 * - 本地日历（local）：三平台通用，事件存应用域 leaf-app.db 的 frond_calendar_events
 * - 系统日历（system）：macOS 经 JXA + EventKit 查询/写入；其他平台 auth=unsupported
 *
 * 自动入会：15s 一跳读取偏好 frond.calendar.autoJoin；会议开始后 1 分钟窗口内
 * 且未入过会时 shell.openExternal 打开会议链接（每会议一次，joinedKeys 上限 50）。
 */
import { execFile } from 'child_process'
import { promisify } from 'util'
import {
  autoJoinDue,
  autoJoinKey,
  extractMeetingLink,
  normalizeCalendarInput,
  type CalendarAuth,
  type CalendarEvent,
  type CalendarEventInput,
  type CalendarNextResult,
  type CalendarProvider,
  type CalendarRangeResult,
  type CalendarStatus
} from '@shared/frond/calendar'
import {
  calendarEventRepository,
  type CalendarEventRepository,
  type LocalCalendarEvent
} from '../db/repos/CalendarEventRepository'
import { frondPreferencesService, type FrondPreferencesService } from './FrondPreferencesService'
import { log } from './LogService'

const execFileAsync = promisify(execFile)

export const CALENDAR_AUTO_JOIN_KEY = 'frond.calendar.autoJoin'

/** EKAuthorizationStatus → 语义（authorized 是 3；1 restricted / 2 denied） */
export function mapAuthStatus(status: number): Exclude<CalendarAuth, 'unsupported'> {
  if (status === 3) return 'authorized'
  if (status === 1 || status === 2) return 'denied'
  return 'notDetermined'
}

const QUERY_WINDOW_HOURS = 48
const JXA_TIMEOUT_MS = 8000
const CACHE_TTL_MS = 30_000
const MAX_SYSTEM_EVENTS = 120

function isMacPlatform(): boolean {
  return process.platform === 'darwin'
}

export function buildAuthStatusScript(): string {
  return `ObjC.import("EventKit")
const status = Number($.EKEventStore.authorizationStatusForEntityType(0))
JSON.stringify({ status: status })`
}

export function buildQueryScript(startSec: number, endSec: number, max: number): string {
  return `ObjC.import("EventKit")
const store = $.EKEventStore.alloc.init
const status = Number($.EKEventStore.authorizationStatusForEntityType(0))
// EKAuthorizationStatus：0 notDetermined / 1 restricted / 2 denied / 3 authorized
if (status !== 3) { JSON.stringify({ status: status, events: [] }) } else {
const start = $.NSDate.alloc.initWithTimeIntervalSince1970(${startSec})
const end = $.NSDate.alloc.initWithTimeIntervalSince1970(${endSec})
const pred = store.predicateForEventsWithStartDateEndDateCalendars(start, end, store.calendarsForEntityType(0))
const evs = store.eventsMatchingPredicate(pred)
const n = Math.min(evs.count, ${max})
const out = []
for (let i = 0; i < n; i++) {
  const e = evs.objectAtIndex(i)
  out.push(JSON.stringify({
    title: String((e.title && e.title.js) || ''),
    start: Number(e.startDate ? e.startDate.timeIntervalSince1970 : 0),
    end: Number(e.endDate ? e.endDate.timeIntervalSince1970 : 0),
    allDay: !!(e.allDay && e.allDay.js),
    location: String((e.location && e.location.js) || '').slice(0, 300),
    notes: String((e.notes && e.notes.js) || '').slice(0, 5000),
    url: String((e.URL && e.URL.absoluteString && e.URL.absoluteString.js) || ''),
    id: String((e.eventIdentifier && e.eventIdentifier.js) || '')
  }))
}
JSON.stringify({ status: 3, events: out })
}`
}

const JXA_REQUEST_SCRIPT = `ObjC.import("EventKit")
const store = $.EKEventStore.alloc.init
const block = ObjC.block("void, BOOL", function() {})
store.requestFullAccessToEventsWithCompletion(block)
"requested"`

export function buildCreateEventScript(input: CalendarEventInput): string {
  const urlAssign = input.url
    ? `if ($.NSURL.URLWithString(${JSON.stringify(input.url)})) ev.URL = $.NSURL.URLWithString(${JSON.stringify(input.url)})`
    : ''
  return `ObjC.import("EventKit")
const store = $.EKEventStore.alloc.init
const status = Number($.EKEventStore.authorizationStatusForEntityType(0))
if (status !== 3) { JSON.stringify({ ok: false, error: 'calendar-not-authorized:' + status }) } else {
let cal = store.defaultCalendarForNewEvents
if (!cal || !cal.allowsContentModifications) {
  const cals = store.calendarsForEntityType(0)
  for (let i = 0; i < cals.count; i++) {
    const c = cals.objectAtIndex(i)
    if (c.allowsContentModifications) { cal = c; break }
  }
}
if (!cal) { JSON.stringify({ ok: false, error: 'no-writable-calendar' }) } else {
const ev = $.EKEvent.eventWithEventStore(store)
ev.title = ${JSON.stringify(input.title)}
ev.startDate = $.NSDate.alloc.initWithTimeIntervalSince1970(${Math.floor(input.startMs / 1000)})
ev.endDate = $.NSDate.alloc.initWithTimeIntervalSince1970(${Math.floor(input.endMs / 1000)})
ev.allDay = ${input.isAllDay ? 'true' : 'false'}
ev.location = ${JSON.stringify(input.location)}
ev.notes = ${JSON.stringify(input.notes)}
${urlAssign}
ev.calendar = cal
const ok = store.saveEventSpanError(ev, 0, null)
JSON.stringify({ ok: !!ok })
}
}`
}

export function buildUpdateEventScript(id: string, input: CalendarEventInput): string {
  const urlAssign = input.url
    ? `ev.URL = $.NSURL.URLWithString(${JSON.stringify(input.url)})`
    : 'ev.URL = null'
  return `ObjC.import("EventKit")
const store = $.EKEventStore.alloc.init
const status = Number($.EKEventStore.authorizationStatusForEntityType(0))
if (status !== 3) { JSON.stringify({ ok: false, error: 'calendar-not-authorized:' + status }) } else {
const ev = store.eventWithIdentifier(${JSON.stringify(id)})
if (!ev) { JSON.stringify({ ok: false, error: 'event-not-found' }) } else {
ev.title = ${JSON.stringify(input.title)}
ev.startDate = $.NSDate.alloc.initWithTimeIntervalSince1970(${Math.floor(input.startMs / 1000)})
ev.endDate = $.NSDate.alloc.initWithTimeIntervalSince1970(${Math.floor(input.endMs / 1000)})
ev.allDay = ${input.isAllDay ? 'true' : 'false'}
ev.location = ${JSON.stringify(input.location)}
ev.notes = ${JSON.stringify(input.notes)}
${urlAssign}
const ok = store.saveEventSpanError(ev, 0, null)
JSON.stringify({ ok: !!ok })
}
}`
}

export function buildDeleteEventScript(id: string): string {
  return `ObjC.import("EventKit")
const store = $.EKEventStore.alloc.init
const status = Number($.EKEventStore.authorizationStatusForEntityType(0))
if (status !== 3) { JSON.stringify({ ok: false, error: 'calendar-not-authorized:' + status }) } else {
const ev = store.eventWithIdentifier(${JSON.stringify(id)})
if (!ev) { JSON.stringify({ ok: false, error: 'event-not-found' }) } else {
const ok = store.removeEventSpanError(ev, 0, null)
JSON.stringify({ ok: !!ok })
}
}`
}

interface RawEvent {
  title: string
  start: number
  end: number
  allDay: boolean
  location: string
  notes: string
  url: string
  id: string
}

/** JXA 双层 JSON 归一化：字符串条目再解一层，坏条目丢弃 */
export function normalizeRawEvents(events: unknown[]): RawEvent[] {
  const out: RawEvent[] = []
  for (const e of events) {
    let raw: unknown = e
    if (typeof e === 'string') {
      try {
        raw = JSON.parse(e)
      } catch {
        continue
      }
    }
    if (raw !== null && typeof raw === 'object') {
      const o = raw as Record<string, unknown>
      out.push({
        title: typeof o.title === 'string' ? o.title : '',
        start: typeof o.start === 'number' ? o.start : 0,
        end: typeof o.end === 'number' ? o.end : 0,
        allDay: o.allDay === true,
        location: typeof o.location === 'string' ? o.location : '',
        notes: typeof o.notes === 'string' ? o.notes : '',
        url: typeof o.url === 'string' ? o.url : '',
        id: typeof o.id === 'string' ? o.id : ''
      })
    }
  }
  return out
}

function toLocalView(row: LocalCalendarEvent): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    startMs: row.startMs,
    endMs: row.endMs,
    isAllDay: row.isAllDay,
    location: row.location,
    notes: row.notes,
    url: row.url,
    provider: 'local',
    meeting: extractMeetingLink({ url: row.url, location: row.location, notes: row.notes })
  }
}

function toSystemView(raw: RawEvent): CalendarEvent {
  return {
    id: raw.id ? `sys:${raw.id}` : '',
    title: raw.title || '(无标题)',
    startMs: Math.round(raw.start * 1000),
    endMs: Math.round(raw.end * 1000),
    isAllDay: raw.allDay,
    location: raw.location,
    notes: raw.notes,
    url: raw.url,
    provider: 'system',
    meeting: extractMeetingLink({ url: raw.url, location: raw.location, notes: raw.notes })
  }
}

export type CalendarRepositoryLike = Pick<
  CalendarEventRepository,
  'listRange' | 'get' | 'create' | 'update' | 'delete' | 'count'
>
export type CalendarPreferencesLike = Pick<FrondPreferencesService, 'get' | 'set'>
export type CalendarExternalOpener = (url: string) => Promise<void>

async function defaultOpenExternal(url: string): Promise<void> {
  const { shell } = await import('electron')
  await shell.openExternal(url)
}

function mapWriteError(error?: string): string {
  if (!error) return '写入失败'
  if (error === 'calendar-not-authorized' || error.startsWith('calendar-not-authorized')) {
    return '日历未授权：请先授权日历访问'
  }
  if (error === 'event-not-found') return '系统日历中未找到该日程'
  return error
}

export class CalendarService {
  private systemCache = new Map<string, { at: number; auth: CalendarAuth; events: RawEvent[] }>()
  private joinedKeys = new Set<string>()
  private watcherTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly repo: CalendarRepositoryLike = calendarEventRepository,
    private readonly prefs: CalendarPreferencesLike = frondPreferencesService,
    private readonly openExternal: CalendarExternalOpener = defaultOpenExternal
  ) {}

  /** 启动自动入会 watcher（幂等；15s 一跳） */
  init(): void {
    if (this.watcherTimer) return
    this.watcherTimer = setInterval(() => {
      void this.autoJoinTick()
    }, 15_000)
  }

  dispose(): void {
    if (this.watcherTimer) {
      clearInterval(this.watcherTimer)
      this.watcherTimer = null
    }
  }

  isAutoJoinEnabled(): boolean {
    try {
      return this.prefs.get(CALENDAR_AUTO_JOIN_KEY) === 'true'
    } catch {
      return false
    }
  }

  setAutoJoinEnabled(enabled: boolean): boolean {
    this.prefs.set(CALENDAR_AUTO_JOIN_KEY, enabled ? 'true' : 'false')
    return enabled
  }

  /** 可单测：单个 tick 是否触发入会（返回触发的 URL） */
  async autoJoinTick(now = Date.now()): Promise<string | null> {
    try {
      if (!this.isAutoJoinEnabled()) return null
      const { next } = await this.getNextEvent()
      if (!next?.meeting) return null
      const candidate = { title: next.title, startMs: next.startMs, meetingUrl: next.meeting.url }
      if (!autoJoinDue(candidate, now, this.joinedKeys)) return null
      // 安全收口：自动入会只打开 http(s) 链接，拒绝自定义协议
      if (!/^https?:\/\//i.test(candidate.meetingUrl)) return null
      this.joinedKeys.add(autoJoinKey(candidate))
      if (this.joinedKeys.size > 50) {
        this.joinedKeys.delete(this.joinedKeys.values().next().value as string)
      }
      await this.openExternal(next.meeting.url)
      return next.meeting.url
    } catch (e) {
      log.warn('calendar-service', '自动入会 tick 失败，下一跳重试', e)
      return null
    }
  }

  async getStatus(): Promise<CalendarStatus> {
    const systemSupported = isMacPlatform()
    let auth: CalendarAuth = 'unsupported'
    if (systemSupported) auth = await this.queryAuthStatus()
    return { auth, systemSupported, autoJoinEnabled: this.isAutoJoinEnabled() }
  }

  async requestAccess(): Promise<{ fired: boolean }> {
    if (!isMacPlatform()) return { fired: false }
    try {
      await execFileAsync('osascript', ['-l', 'JavaScript', '-e', JXA_REQUEST_SCRIPT], {
        timeout: 5000
      })
      return { fired: true }
    } catch {
      return { fired: false }
    }
  }

  /** 合并本地 + 系统事件，供月视图使用；返回与 [fromMs,toMs) 有交集的事件 */
  async getRange(fromMs: number, toMs: number): Promise<CalendarRangeResult> {
    const local = this.repo.listRange(fromMs, toMs).map(toLocalView)
    if (!isMacPlatform()) {
      return { auth: 'unsupported', events: local.sort(sortByStart) }
    }
    const startSec = Math.floor(fromMs / 1000)
    const endSec = Math.ceil(toMs / 1000)
    const { auth, events } = await this.querySystemEvents(startSec, endSec, MAX_SYSTEM_EVENTS)
    const system = events
      .filter((e) => e.end * 1000 > fromMs && e.start * 1000 < toMs)
      .map(toSystemView)
    return { auth, events: [...local, ...system].sort(sortByStart) }
  }

  /** 未来 N 天日程（含全天事件） */
  async getSchedule(days = 7): Promise<CalendarRangeResult> {
    const clamped = Math.min(60, Math.max(1, Math.floor(days)))
    const now = Date.now()
    return this.getRange(now, now + clamped * 24 * 3600_000)
  }

  /** 下一个会议：现在起 48h 内最早的非全天未结束事件 */
  async getNextEvent(): Promise<CalendarNextResult> {
    const now = Date.now()
    const { auth, events } = await this.getRange(now, now + QUERY_WINDOW_HOURS * 3600_000)
    const next = events.find((e) => !e.isAllDay && e.endMs > now) ?? null
    return { auth, next }
  }

  async createEvent(
    raw: unknown,
    provider: CalendarProvider = 'local'
  ): Promise<{ ok: boolean; id?: string; error?: string }> {
    const normalized = normalizeCalendarInput(raw)
    if (!normalized.ok) return { ok: false, error: normalized.error }
    if (provider === 'system') {
      if (!isMacPlatform()) return { ok: false, error: '当前平台不支持系统日历写入' }
      const result = await this.runWriteScript(buildCreateEventScript(normalized.value))
      return result.ok ? { ok: true } : result
    }
    try {
      const created = this.repo.create(normalized.value)
      return { ok: true, id: created.id }
    } catch (e) {
      log.error('calendar-service', '创建本地日程失败', e)
      return { ok: false, error: '创建日程失败' }
    }
  }

  async updateEvent(id: string, raw: unknown): Promise<{ ok: boolean; error?: string }> {
    if (!id || typeof id !== 'string') return { ok: false, error: '缺少事件标识' }
    const normalized = normalizeCalendarInput(raw)
    if (!normalized.ok) return { ok: false, error: normalized.error }
    if (id.startsWith('sys:')) {
      if (!isMacPlatform()) return { ok: false, error: '当前平台不支持系统日历写入' }
      const realId = id.slice(4)
      if (!realId) return { ok: false, error: '缺少事件标识' }
      return this.runWriteScript(buildUpdateEventScript(realId, normalized.value))
    }
    try {
      const updated = this.repo.update(id, normalized.value)
      return updated ? { ok: true } : { ok: false, error: '日程不存在' }
    } catch (e) {
      log.error('calendar-service', '更新本地日程失败', e)
      return { ok: false, error: '更新日程失败' }
    }
  }

  async deleteEvent(id: string): Promise<{ ok: boolean; error?: string }> {
    if (!id || typeof id !== 'string') return { ok: false, error: '缺少事件标识' }
    if (id.startsWith('sys:')) {
      if (!isMacPlatform()) return { ok: false, error: '当前平台不支持系统日历写入' }
      const realId = id.slice(4)
      if (!realId) return { ok: false, error: '缺少事件标识' }
      return this.runWriteScript(buildDeleteEventScript(realId))
    }
    try {
      const ok = this.repo.delete(id)
      return ok ? { ok: true } : { ok: false, error: '日程不存在' }
    } catch (e) {
      log.error('calendar-service', '删除本地日程失败', e)
      return { ok: false, error: '删除日程失败' }
    }
  }

  /** 仅测试/调试用：清空运行态缓存 */
  clearCache(): void {
    this.systemCache.clear()
  }

  private async queryAuthStatus(): Promise<Exclude<CalendarAuth, 'unsupported'>> {
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-l', 'JavaScript', '-e', buildAuthStatusScript()],
        { timeout: 4000 }
      )
      const parsed = JSON.parse(String(stdout || '{}')) as { status?: number }
      return mapAuthStatus(typeof parsed.status === 'number' ? parsed.status : 0)
    } catch {
      return 'notDetermined'
    }
  }

  private async querySystemEvents(
    startSec: number,
    endSec: number,
    max: number
  ): Promise<{ auth: CalendarAuth; events: RawEvent[] }> {
    const key = `${startSec}:${endSec}:${max}`
    const cached = this.systemCache.get(key)
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return { auth: cached.auth, events: cached.events }
    }
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-l', 'JavaScript', '-e', buildQueryScript(startSec, endSec, max)],
        { timeout: JXA_TIMEOUT_MS }
      )
      const parsed = JSON.parse(String(stdout || '{}')) as { status?: number; events?: unknown[] }
      const auth = mapAuthStatus(typeof parsed.status === 'number' ? parsed.status : 0)
      let events: RawEvent[] = []
      if (auth === 'authorized') {
        events = normalizeRawEvents(parsed.events ?? [])
      } else if (parsed.status === 0) {
        // notDetermined：顺手拉起系统授权弹窗（fire-and-forget，下次查询生效）
        void this.requestAccess()
      }
      this.putCache(key, { at: Date.now(), auth, events })
      return { auth, events }
    } catch (e) {
      log.warn('calendar-service', '系统日历查询失败，已降级为无系统日程', e)
      return { auth: 'notDetermined', events: [] }
    }
  }

  private putCache(
    key: string,
    value: { at: number; auth: CalendarAuth; events: RawEvent[] }
  ): void {
    if (this.systemCache.size >= 12) this.systemCache.clear()
    this.systemCache.set(key, value)
  }

  private async runWriteScript(script: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', script], {
        timeout: JXA_TIMEOUT_MS
      })
      const parsed = JSON.parse(String(stdout || '{}')) as { ok?: boolean; error?: string }
      if (parsed.ok) {
        this.systemCache.clear()
        return { ok: true }
      }
      return { ok: false, error: mapWriteError(parsed.error) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }
}

function sortByStart(a: CalendarEvent, b: CalendarEvent): number {
  if (a.startMs !== b.startMs) return a.startMs - b.startMs
  if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1
  return a.endMs - b.endMs
}

export const calendarService = new CalendarService()
