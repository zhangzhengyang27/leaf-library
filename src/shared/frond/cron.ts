/**
 * Leaf × Frond · 极简 cron（标准 5 字段：分 时 日 月 周，本机本地时间）
 *
 * 每字段允许：通配、单值、区间 a-b、逗号列表、斜杠步进。
 * 不支持秒、`@daily` 别名与时区换算；解析失败一律返回 null（fail-closed）。
 */
export interface CronSpec {
  minutes: Set<number>
  hours: Set<number>
  daysOfMonth: Set<number>
  months: Set<number>
  daysOfWeek: Set<number>
  source: string
}

const RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6]
]

function parseField(raw: string, [min, max]: [number, number]): Set<number> | null {
  const out = new Set<number>()
  for (const part of raw.split(',')) {
    if (part === '') return null
    const [body = '', stepStr] = part.split('/')
    let step = 1
    if (stepStr !== undefined) {
      if (!/^\d+$/.test(stepStr)) return null
      step = Number(stepStr)
      if (step < 1 || step > max - min + 1) return null
    }
    let from = min
    let to = max
    if (body !== '*' && body !== '') {
      const range = /^(\d+)(?:-(\d+))?$/.exec(body)
      if (!range) return null
      from = Number(range[1]!)
      to = range[2] === undefined ? (stepStr !== undefined ? max : from) : Number(range[2])
    }
    if (from < min || to > max || from > to) return null
    for (let v = from; v <= to; v += step) out.add(v)
  }
  return out.size > 0 ? out : null
}

export function parseCron(source: string): CronSpec | null {
  const parts = (source ?? '').trim().split(/\s+/)
  if (parts.length !== 5) return null
  const [minutes, hours, daysOfMonth, months, daysOfWeek] = parts.map((p, i) =>
    parseField(p, RANGES[i]!)
  )
  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeek) return null
  return { minutes, hours, daysOfMonth, months, daysOfWeek, source: parts.join(' ') }
}

/** 只有日与周两个字段都受限时取并集（标准 cron 语义），单边受限按该字段判定 */
export function cronMatches(spec: CronSpec, at: Date): boolean {
  const domRestricted = spec.daysOfMonth.size !== 31
  const dowRestricted = spec.daysOfWeek.size !== 7
  const domOk = spec.daysOfMonth.has(at.getDate())
  const dowOk = spec.daysOfWeek.has(at.getDay())
  const dayOk = domRestricted && dowRestricted ? domOk || dowOk : domRestricted ? domOk : dowOk
  return (
    spec.minutes.has(at.getMinutes()) &&
    spec.hours.has(at.getHours()) &&
    spec.months.has(at.getMonth() + 1) &&
    dayOk
  )
}

/** 从 from 所在自然日起 24 小时内触发次数（逐分钟按真实判据计数） */
export function firesPerDay(spec: CronSpec, from = new Date()): number {
  const start = new Date(from)
  start.setHours(0, 0, 0, 0)
  let n = 0
  for (let i = 0; i < 1440; i++) {
    if (cronMatches(spec, new Date(start.getTime() + i * 60_000))) n++
  }
  return n
}

export function cronError(source: string): string | null {
  const parts = (source ?? '').trim().split(/\s+/)
  if (parts.length !== 5) {
    return `需要 5 个字段（分 时 日 月 周），当前 ${parts.filter(Boolean).length} 个`
  }
  if (!parseCron(source)) return '字段里有超出范围或写错的取值'
  return null
}
