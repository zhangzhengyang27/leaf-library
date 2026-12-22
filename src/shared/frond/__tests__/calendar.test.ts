import { describe, it, expect } from 'vitest'
import {
  autoJoinDue,
  autoJoinKey,
  buildMonthGrid,
  extractMeetingLink,
  monthRangeMs,
  normalizeCalendarInput
} from '../calendar'

describe('calendar 纯逻辑', () => {
  it('extractMeetingLink 按 URL > 位置 > 备注识别服务商', () => {
    expect(extractMeetingLink({ url: 'https://zoom.us/j/123456' })).toEqual({
      url: 'https://zoom.us/j/123456',
      provider: 'zoom'
    })
    expect(
      extractMeetingLink({ location: '会议室；https://meet.google.com/abc-defg-hij' })
    ).toEqual({
      url: 'https://meet.google.com/abc-defg-hij',
      provider: 'meet'
    })
    expect(
      extractMeetingLink({ notes: 'Teams: https://teams.microsoft.com/l/meetup-join/xxx.' })
    ).toEqual({
      url: 'https://teams.microsoft.com/l/meetup-join/xxx',
      provider: 'teams'
    })
    expect(extractMeetingLink({ notes: '参考 https://example.com/doc' })).toEqual({
      url: 'https://example.com/doc',
      provider: 'generic'
    })
    expect(extractMeetingLink({ location: '三楼会议室' })).toBeNull()
  })

  it('autoJoinDue 仅在开始后 1 分钟窗口内且未入过会时触发', () => {
    const event = { title: '周会', startMs: 1_000_000, meetingUrl: 'https://zoom.us/j/1' }
    const joined = new Set<string>()
    expect(autoJoinDue(event, 999_999, joined)).toBe(false)
    expect(autoJoinDue(event, 1_000_000, joined)).toBe(true)
    expect(autoJoinDue(event, 1_060_000, joined)).toBe(true)
    expect(autoJoinDue(event, 1_060_001, joined)).toBe(false)
    const key = autoJoinKey(event)
    joined.add(key)
    expect(autoJoinDue(event, 1_000_500, joined)).toBe(false)
    expect(autoJoinDue({ ...event, meetingUrl: null }, 1_000_500, new Set())).toBe(false)
  })

  it('normalizeCalendarInput 校验标题、时间顺序与时长上限', () => {
    expect(normalizeCalendarInput({ title: '', startMs: 1, endMs: 2 }).ok).toBe(false)
    expect(normalizeCalendarInput({ title: '会', startMs: 10, endMs: 10 }).ok).toBe(false)
    expect(
      normalizeCalendarInput({ title: '会', startMs: 0, endMs: 366 * 24 * 3600_000 * 2 }).ok
    ).toBe(false)
    const ok = normalizeCalendarInput({
      title: '  周会  ',
      startMs: 1000.4,
      endMs: 2000.6,
      location: ' A ',
      notes: 123,
      url: 'https://zoom.us/j/1'
    })
    expect(ok).toEqual({
      ok: true,
      value: {
        title: '周会',
        startMs: 1000,
        endMs: 2001,
        isAllDay: false,
        location: 'A',
        notes: '',
        url: 'https://zoom.us/j/1'
      }
    })
  })

  it('buildMonthGrid 周一起始生成 42 格并标记今天', () => {
    const today = new Date(2026, 11, 20) // 2026-12-20 周日
    const grid = buildMonthGrid(2026, 11, today)
    expect(grid).toHaveLength(42)
    expect(grid[0]!.dateKey).toBe('2026-11-30') // 12/1 是周二，前一格为 11/30 周一
    expect(grid[0]!.inMonth).toBe(false)
    const todayCell = grid.find((c) => c.dateKey === '2026-12-20')
    expect(todayCell).toMatchObject({ day: 20, inMonth: true, isToday: true })
    expect(grid.filter((c) => c.inMonth)).toHaveLength(31)
  })

  it('monthRangeMs 返回自然月 [start, nextMonthStart)', () => {
    const { fromMs, toMs } = monthRangeMs(2026, 11)
    expect(new Date(fromMs).getDate()).toBe(1)
    expect(new Date(fromMs).getMonth()).toBe(11)
    expect(new Date(toMs).getMonth()).toBe(0)
    expect(new Date(toMs).getFullYear()).toBe(2027)
  })
})
