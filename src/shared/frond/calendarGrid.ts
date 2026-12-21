/**
 * 启动器日历内联页（月视图）的纯日期计算。
 * 所有时间戳均为本地时区零点/次日零点，避免跨时区与 DST 造成日期错位。
 */
export interface CalendarGridDay {
  year: number
  /** 0-11（可为 -1 / 12，表示前后月份填充格） */
  month: number
  date: number
  currentMonth: boolean
  /** 该格本地零点时间戳 */
  timestamp: number
  dayKey: string
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function localDayKey(timestamp: number): string {
  const d = new Date(timestamp)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function monthDayKey(year: number, month: number, date: number): string {
  const d = new Date(year, month, date)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** 生成 6 行 × 7 列 = 42 格的月视图（周日开头），含前后月份填充格 */
export function buildMonthGrid(year: number, month: number): CalendarGridDay[] {
  const first = new Date(year, month, 1)
  const startOffset = first.getDay()
  const cells: CalendarGridDay[] = []

  for (let i = startOffset - 1; i >= 0; i--) {
    cells.push(makeCell(year, month, -i, false))
  }
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(makeCell(year, month, d, true))
  }
  let nextDay = 1
  while (cells.length < 42) {
    cells.push(makeCell(year, month + 1, nextDay, false))
    nextDay += 1
  }
  return cells
}

function makeCell(
  year: number,
  month: number,
  date: number,
  currentMonth: boolean
): CalendarGridDay {
  const d = new Date(year, month, date)
  const timestamp = d.getTime()
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    date: d.getDate(),
    currentMonth,
    timestamp,
    dayKey: localDayKey(timestamp)
  }
}

/** 某本地零点的 [start, end) 区间（次日零点为 end） */
export function dayBounds(timestamp: number): { start: number; end: number } {
  const d = new Date(timestamp)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
  return { start, end }
}

/** 按本地日聚合带时间戳的条目数量，键为 YYYY-MM-DD */
export function countByLocalDay(timestamps: Iterable<number>): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const ts of timestamps) {
    const key = localDayKey(ts)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

export function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const d = new Date(year, month + delta, 1)
  return { year: d.getFullYear(), month: d.getMonth() }
}
