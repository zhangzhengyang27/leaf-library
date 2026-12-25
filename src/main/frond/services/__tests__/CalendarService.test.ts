import { describe, expect, it } from 'vitest'
import {
  CalendarService,
  buildCreateEventScript,
  buildDeleteEventScript,
  buildQueryScript,
  buildUpdateEventScript,
  mapAuthStatus,
  normalizeRawEvents,
  type CalendarPreferencesLike,
  type CalendarRepositoryLike
} from '../CalendarService'
import type {
  LocalCalendarEvent,
  LocalCalendarEventInput
} from '../../db/repos/CalendarEventRepository'

class FakeCalendarRepo implements CalendarRepositoryLike {
  rows: LocalCalendarEvent[] = []
  private seq = 0

  listRange(fromMs: number, toMs: number): LocalCalendarEvent[] {
    return this.rows
      .filter((r) => r.startMs < toMs && r.endMs > fromMs)
      .sort((a, b) => a.startMs - b.startMs)
  }

  get(id: string): LocalCalendarEvent | null {
    return this.rows.find((r) => r.id === id) ?? null
  }

  create(input: LocalCalendarEventInput): LocalCalendarEvent {
    const row: LocalCalendarEvent = {
      id: `local-${++this.seq}`,
      ...input,
      createdAt: 1,
      updatedAt: 1
    }
    this.rows.push(row)
    return row
  }

  update(id: string, input: LocalCalendarEventInput): LocalCalendarEvent | null {
    const idx = this.rows.findIndex((r) => r.id === id)
    if (idx < 0) return null
    this.rows[idx] = { ...this.rows[idx]!, ...input, updatedAt: 2 }
    return this.rows[idx]!
  }

  delete(id: string): boolean {
    const before = this.rows.length
    this.rows = this.rows.filter((r) => r.id !== id)
    return this.rows.length !== before
  }

  count(): number {
    return this.rows.length
  }
}

class FakePrefs implements CalendarPreferencesLike {
  values = new Map<string, string>()
  get(key: string): string | null {
    return this.values.get(key) ?? null
  }
  set(key: string, value: string): void {
    this.values.set(key, value)
  }
}

describe('CalendarService 纯函数与脚本构造', () => {
  it('mapAuthStatus 严格区分 authorized=3 / restricted=1 / denied=2', () => {
    expect(mapAuthStatus(3)).toBe('authorized')
    expect(mapAuthStatus(1)).toBe('denied')
    expect(mapAuthStatus(2)).toBe('denied')
    expect(mapAuthStatus(0)).toBe('notDetermined')
    expect(mapAuthStatus(99)).toBe('notDetermined')
  })

  it('normalizeRawEvents 解开双层 JSON 并丢弃坏条目', () => {
    const raw = normalizeRawEvents([
      JSON.stringify({
        title: '周会',
        start: 100,
        end: 200,
        allDay: false,
        location: 'A',
        notes: '',
        url: '',
        id: 'ev1'
      }),
      'not-json',
      { title: '直接对象', start: 300, end: 400, allDay: true },
      null
    ])
    expect(raw).toHaveLength(2)
    expect(raw[0]).toMatchObject({ title: '周会', id: 'ev1', start: 100 })
    expect(raw[1]).toMatchObject({ title: '直接对象', allDay: true, id: '', location: '' })
  })

  it('JXA 脚本对引号与换行做 JSON 转义，并携带标题/时间', () => {
    const query = buildQueryScript(1000, 2000, 60)
    expect(query).toContain('predicateForEventsWithStartDateEndDateCalendars')
    expect(query).toContain('const n = Math.min(evs.count, 60)')

    const input = {
      title: '周会 "A"\n第二行',
      startMs: 1_700_000_000_000,
      endMs: 1_700_000_360_000,
      isAllDay: false,
      location: '会议室',
      notes: 'https://zoom.us/j/123',
      url: ''
    }
    const create = buildCreateEventScript(input)
    expect(create).toContain(JSON.stringify(input.title))
    expect(create).toContain('1700000000')
    expect(create).toContain('1700000360')
    expect(create).toContain('saveEventSpanError')

    const update = buildUpdateEventScript('ev"1', input)
    expect(update).toContain('eventWithIdentifier("ev\\"1")')
    expect(update).toContain('ev.notes = "https://zoom.us/j/123"')

    const del = buildDeleteEventScript('ev-1')
    expect(del).toContain('removeEventSpanError')
    expect(del).toContain('eventWithIdentifier("ev-1")')
  })
})

describe('CalendarService 本地 Provider 与自动入会', () => {
  it('创建/更新/删除本地日程，提取会议链接并按范围合并', async () => {
    const repo = new FakeCalendarRepo()
    const prefs = new FakePrefs()
    const svc = new CalendarService(repo, prefs)
    const base = Date.now()

    const bad = await svc.createEvent({ title: '', startMs: base, endMs: base + 1000 })
    expect(bad).toEqual({ ok: false, error: '标题不能为空' })

    const created = await svc.createEvent({
      title: '项目周会',
      startMs: base + 3600_000,
      endMs: base + 7200_000,
      location: '三楼',
      notes: 'Zoom: https://zoom.us/j/987654321'
    })
    expect(created.ok).toBe(true)
    expect(created.id).toBe('local-1')

    const range = await svc.getRange(base, base + 24 * 3600_000)
    expect(range.events).toHaveLength(1)
    expect(range.events[0]).toMatchObject({
      id: 'local-1',
      provider: 'local',
      meeting: { provider: 'zoom', url: 'https://zoom.us/j/987654321' }
    })

    const updated = await svc.updateEvent('local-1', {
      title: '项目周会（改期）',
      startMs: base + 2 * 3600_000,
      endMs: base + 3 * 3600_000
    })
    expect(updated).toEqual({ ok: true })
    expect(repo.get('local-1')?.title).toBe('项目周会（改期）')

    const missing = await svc.updateEvent('nope', {
      title: 'x',
      startMs: base,
      endMs: base + 1000
    })
    expect(missing.ok).toBe(false)

    expect(await svc.deleteEvent('local-1')).toEqual({ ok: true })
    expect(repo.count()).toBe(0)
    expect((await svc.deleteEvent('local-1')).ok).toBe(false)
  })

  it('getNextEvent 返回未结束的最早非全天事件', async () => {
    const repo = new FakeCalendarRepo()
    const svc = new CalendarService(repo, new FakePrefs())
    const now = Date.now()
    repo.create({
      title: '全天活动',
      startMs: now - 3600_000,
      endMs: now + 6 * 3600_000,
      isAllDay: true,
      location: '',
      notes: '',
      url: ''
    })
    repo.create({
      title: '即将开始',
      startMs: now + 30 * 60_000,
      endMs: now + 60 * 60_000,
      isAllDay: false,
      location: '',
      notes: 'https://meet.google.com/abc-defg-hij',
      url: ''
    })
    repo.create({
      title: '正在进行',
      startMs: now - 5 * 60_000,
      endMs: now + 25 * 60_000,
      isAllDay: false,
      location: '',
      notes: 'https://meet.google.com/abc-defg-hij',
      url: ''
    })
    const { next } = await svc.getNextEvent()
    expect(next?.title).toBe('正在进行')
    expect(next?.meeting?.provider).toBe('meet')
  })

  it('自动入会：关闭时不触发；开启后同一会议只打开一次', async () => {
    const repo = new FakeCalendarRepo()
    const prefs = new FakePrefs()
    const opened: string[] = []
    const svc = new CalendarService(repo, prefs, async (url) => {
      opened.push(url)
    })
    const now = Date.now()
    repo.create({
      title: '站会',
      startMs: now - 10_000,
      endMs: now + 20 * 60_000,
      isAllDay: false,
      location: '',
      notes: 'https://zoom.us/j/111',
      url: ''
    })

    expect(await svc.autoJoinTick(now)).toBeNull()
    expect(opened).toHaveLength(0)

    expect(svc.setAutoJoinEnabled(true)).toBe(true)
    expect(await svc.autoJoinTick(now)).toBe('https://zoom.us/j/111')
    expect(opened).toEqual(['https://zoom.us/j/111'])
    expect(await svc.autoJoinTick(now + 1000)).toBeNull()
    expect(opened).toHaveLength(1)
    expect(prefs.get('frond.calendar.autoJoin')).toBe('true')
  })
})
