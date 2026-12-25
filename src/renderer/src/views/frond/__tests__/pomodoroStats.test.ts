import { describe, expect, it } from 'vitest'
import type { HeatmapCell } from '@shared/frond/wire/pomodoro'
import { buildHeatmapRows, heatLevel, heatmapSummary } from '../pomodoroStats'

function cell(day: number, hour: number, date: string, workMinutes: number): HeatmapCell {
  return { day, hour, date, workMinutes }
}

describe('pomodoroStats', () => {
  it('热力级别按峰值归一化，0/负值归 0', () => {
    expect(heatLevel(0, 30)).toBe(0)
    expect(heatLevel(-5, 30)).toBe(0)
    expect(heatLevel(3, 30)).toBe(1)
    expect(heatLevel(10, 30)).toBe(2)
    expect(heatLevel(18, 30)).toBe(3)
    expect(heatLevel(30, 30)).toBe(4)
    expect(heatLevel(5, 0)).toBe(4)
  })

  it('按 day 聚合并从真实 date 推导星期标签', () => {
    const rows = buildHeatmapRows([
      cell(0, 9, '2026-12-14', 25), // 周一
      cell(0, 10, '2026-12-14', 15),
      cell(1, 14, '2026-12-15', 30) // 周二
    ])
    expect(rows.map((r) => [r.day, r.date, r.weekday])).toEqual([
      [0, '2026-12-14', '一'],
      [1, '2026-12-15', '二']
    ])
    expect(rows[0]!.byHour.get(9)).toBe(25)
    expect(rows[0]!.byHour.get(10)).toBe(15)
    expect(rows[0]!.byHour.get(23)).toBeUndefined()
  })

  it('汇总总分钟、峰值与最高时段；无记录时 peak 为 null', () => {
    expect(heatmapSummary([cell(0, 9, '2026-12-14', 25), cell(1, 14, '2026-12-15', 40)])).toEqual({
      totalMinutes: 65,
      maxMinutes: 40,
      peak: { date: '2026-12-15', hour: 14, workMinutes: 40 }
    })
    expect(heatmapSummary([])).toEqual({ totalMinutes: 0, maxMinutes: 0, peak: null })
  })
})
