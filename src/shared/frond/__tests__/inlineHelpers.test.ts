import { describe, expect, it } from 'vitest'
import {
  buildMonthGrid,
  countByLocalDay,
  dayBounds,
  localDayKey,
  shiftMonth
} from '../calendarGrid'
import {
  EVENT_DURATIONS,
  INLINE_FORM_KINDS,
  formatDurationLabel,
  normalizeEventDraft,
  normalizeNoteDraft,
  normalizeReminderDraft,
  normalizeSnippetDraft,
  parseLocalDateTime,
  todayLocalDate
} from '../inlineForm'
import { isAllowedLauncherRoute } from '../launcherRoutes'

describe('calendarGrid', () => {
  it('固定生成 42 格且日期连续、dayKey 唯一', () => {
    for (const [y, m] of [
      [2026, 11],
      [2026, 1],
      [2024, 1]
    ] as const) {
      const grid = buildMonthGrid(y, m)
      expect(grid).toHaveLength(42)
      expect(new Set(grid.map((c) => c.dayKey)).size).toBe(42)
      for (let i = 1; i < grid.length; i++) {
        expect(grid[i]!.timestamp).toBeGreaterThan(grid[i - 1]!.timestamp)
        const prev = new Date(grid[i - 1]!.timestamp)
        const expected = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1)
        expect(grid[i]!.timestamp).toBe(expected.getTime())
      }
      const current = grid.filter((c) => c.currentMonth)
      expect(current).toHaveLength(new Date(y, m + 1, 0).getDate())
      expect(current[0]!.date).toBe(1)
    }
  })

  it('2026-12 从周日开头且首格为 11/29、末格为次年 1/9', () => {
    const grid = buildMonthGrid(2026, 11)
    expect(grid[0]!.dayKey).toBe('2026-11-29')
    expect(grid[0]!.currentMonth).toBe(false)
    expect(grid[2]!.dayKey).toBe('2026-12-01')
    expect(grid[41]!.dayKey).toBe('2027-01-09')
    expect(grid[41]!.year).toBe(2027)
    expect(grid[41]!.month).toBe(0)
  })

  it('dayBounds 返回本地零点到次日零点', () => {
    const ts = new Date(2026, 11, 21, 15, 30).getTime()
    const { start, end } = dayBounds(ts)
    expect(start).toBe(new Date(2026, 11, 21).getTime())
    expect(end).toBe(new Date(2026, 11, 22).getTime())
    expect(localDayKey(ts)).toBe('2026-12-21')
  })

  it('countByLocalDay 按本地日聚合', () => {
    const a = new Date(2026, 11, 21, 0, 1).getTime()
    const b = new Date(2026, 11, 21, 23, 59).getTime()
    const c = new Date(2026, 11, 22, 8, 0).getTime()
    expect(countByLocalDay([a, b, c])).toEqual({ '2026-12-21': 2, '2026-12-22': 1 })
  })

  it('shiftMonth 跨年切换', () => {
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 })
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth(2026, 5, -3)).toEqual({ year: 2026, month: 2 })
  })
})

describe('inlineForm', () => {
  it('parseLocalDateTime 解析合法日期时间并拒绝溢出日期', () => {
    expect(parseLocalDateTime('2026-12-21', '09:30')).toBe(new Date(2026, 11, 21, 9, 30).getTime())
    expect(parseLocalDateTime('2026-12-21', '')).toBe(new Date(2026, 11, 21, 9, 0).getTime())
    expect(parseLocalDateTime('2026-02-31', '09:00')).toBeNull()
    expect(parseLocalDateTime('2026-13-01', '09:00')).toBeNull()
    expect(parseLocalDateTime('2026-12-21', '24:00')).toBeNull()
    expect(parseLocalDateTime('2026-12-21', '9点')).toBeNull()
    expect(parseLocalDateTime('', '09:00')).toBeNull()
  })

  it('normalizeSnippetDraft 校验必填并裁剪空白', () => {
    expect(normalizeSnippetDraft('  ', 'x', '')).toEqual({ ok: false, error: '请填写片段名称' })
    expect(normalizeSnippetDraft('名', ' ', '')).toEqual({ ok: false, error: '请填写片段内容' })
    expect(normalizeSnippetDraft(' 问候 ', ' 你好 ', ' ;hi ')).toEqual({
      ok: true,
      value: { name: '问候', content: '你好', trigger: ';hi' }
    })
    expect(normalizeSnippetDraft('问候', '你好', '  ')).toEqual({
      ok: true,
      value: { name: '问候', content: '你好' }
    })
  })

  it('normalizeReminderDraft 支持无时间提醒与非法时间拦截', () => {
    expect(normalizeReminderDraft('', '', '', '')).toEqual({ ok: false, error: '请填写提醒标题' })
    expect(normalizeReminderDraft('喝水', '', '', '')).toEqual({
      ok: true,
      value: { title: '喝水', notes: '', remindAt: null }
    })
    expect(normalizeReminderDraft('喝水', '', '', '10:00').ok).toBe(false)
    const res = normalizeReminderDraft(' 喝水 ', ' 备注 ', '2026-12-21', '10:00')
    expect(res).toEqual({
      ok: true,
      value: {
        title: '喝水',
        notes: '备注',
        remindAt: new Date(2026, 11, 21, 10, 0).getTime()
      }
    })
  })

  it('normalizeNoteDraft 至少需要标题或内容', () => {
    expect(normalizeNoteDraft(' ', '')).toEqual({ ok: false, error: '请填写笔记标题或内容' })
    expect(normalizeNoteDraft('', '正文')).toEqual({
      ok: true,
      value: { title: '', content: '正文' }
    })
  })

  it('normalizeEventDraft 计算结束时间并校验时长', () => {
    const ok = normalizeEventDraft('会议', '2026-12-21', '14:00', 90)
    expect(ok).toEqual({
      ok: true,
      value: {
        title: '会议',
        startMs: new Date(2026, 11, 21, 14, 0).getTime(),
        endMs: new Date(2026, 11, 21, 15, 30).getTime()
      }
    })
    expect(normalizeEventDraft('', '2026-12-21', '14:00', 60).ok).toBe(false)
    expect(normalizeEventDraft('会议', '', '14:00', 60).ok).toBe(false)
    expect(normalizeEventDraft('会议', '2026-02-30', '14:00', 60).ok).toBe(false)
    expect(normalizeEventDraft('会议', '2026-12-21', '14:00', 10).ok).toBe(false)
    expect(normalizeEventDraft('会议', '2026-12-21', '14:00', 800).ok).toBe(false)
  })

  it('todayLocalDate / formatDurationLabel / 表单类型元数据', () => {
    expect(todayLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(formatDurationLabel(30)).toBe('30 分钟')
    expect(formatDurationLabel(60)).toBe('1 小时')
    expect(formatDurationLabel(90)).toBe('1 小时 30 分钟')
    expect(EVENT_DURATIONS).toEqual([30, 60, 90, 120])
    expect(INLINE_FORM_KINDS.map((k) => k.id)).toEqual([
      'snippet',
      'reminder',
      'note',
      'event',
      'quicklink'
    ])
  })
})

describe('isAllowedLauncherRoute', () => {
  it('允许白名单路径与设置页 tab 查询参数', () => {
    expect(isAllowedLauncherRoute('/settings')).toBe(true)
    expect(isAllowedLauncherRoute('/settings?tab=frond')).toBe(true)
    expect(isAllowedLauncherRoute('/settings?tab=shortcuts')).toBe(true)
    expect(isAllowedLauncherRoute('/calendar')).toBe(true)
  })

  it('拒绝非白名单、路径穿越与协议相对地址', () => {
    expect(isAllowedLauncherRoute('/admin')).toBe(false)
    expect(isAllowedLauncherRoute('/settings/../admin')).toBe(false)
    expect(isAllowedLauncherRoute('//evil.com/settings')).toBe(false)
    expect(isAllowedLauncherRoute('https://evil.com/settings')).toBe(false)
    expect(isAllowedLauncherRoute('/settings#x')).toBe(false)
    expect(isAllowedLauncherRoute('/settings?x=' + 'a'.repeat(200))).toBe(false)
    expect(isAllowedLauncherRoute('')).toBe(false)
    expect(isAllowedLauncherRoute(123)).toBe(false)
    expect(isAllowedLauncherRoute('/settings\\..\\x')).toBe(false)
  })
})
