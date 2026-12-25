/**
 * 番茄钟统计展示辅助（纯函数，便于单测）
 *
 * - 热力级别 0..4：按当前窗口峰值归一化，0 表示无专注
 * - 热力图行：按 day 聚合，星期标签从真实 date 推导（不拿行号猜星期）
 * - 汇总：总专注分钟数、峰值与最高时段
 */
import type { HeatmapCell } from '@shared/frond/wire/pomodoro'

export type HeatLevel = 0 | 1 | 2 | 3 | 4

export interface HeatmapRow {
  day: number
  date: string
  weekday: string
  byHour: Map<number, number>
}

export interface HeatmapSummary {
  totalMinutes: number
  maxMinutes: number
  peak: { date: string; hour: number; workMinutes: number } | null
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

export function heatLevel(minutes: number, maxMinutes: number): HeatLevel {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0
  const max = Number.isFinite(maxMinutes) && maxMinutes > 0 ? maxMinutes : 1
  const ratio = minutes / max
  if (ratio >= 0.8) return 4
  if (ratio >= 0.55) return 3
  if (ratio >= 0.3) return 2
  return 1
}

export function buildHeatmapRows(cells: HeatmapCell[]): HeatmapRow[] {
  const map = new Map<number, HeatmapRow>()
  for (const cell of cells) {
    let row = map.get(cell.day)
    if (!row) {
      const d = new Date(`${cell.date}T00:00:00`)
      const weekday = Number.isNaN(d.getTime()) ? '' : (WEEKDAYS[d.getDay()] ?? '')
      row = { day: cell.day, date: cell.date, weekday, byHour: new Map() }
      map.set(cell.day, row)
    }
    const minutes = Number.isFinite(cell.workMinutes) ? Math.max(0, cell.workMinutes) : 0
    row.byHour.set(cell.hour, (row.byHour.get(cell.hour) ?? 0) + minutes)
  }
  return [...map.values()].sort((a, b) => a.day - b.day)
}

export function heatmapSummary(cells: HeatmapCell[]): HeatmapSummary {
  let totalMinutes = 0
  let maxMinutes = 0
  let peak: HeatmapSummary['peak'] = null
  for (const cell of cells) {
    const minutes = Number.isFinite(cell.workMinutes) ? Math.max(0, cell.workMinutes) : 0
    totalMinutes += minutes
    if (minutes > maxMinutes) maxMinutes = minutes
    if (minutes > 0 && (!peak || minutes > peak.workMinutes)) {
      peak = { date: cell.date, hour: cell.hour, workMinutes: minutes }
    }
  }
  return { totalMinutes, maxMinutes, peak }
}
