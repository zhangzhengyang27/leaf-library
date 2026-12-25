/**
 * 截图索引查询解析（对齐 Raycast 语法）：
 * `name:invoice`、`text:发票号`、`date:yesterday|today|"last week"`，
 * 多词值用引号；其余 token 作为自由文本（匹配文件名或 OCR 文本）。
 * 未知 `date:` 值原样并入自由文本。
 */
export interface ShotSearchFilter {
  /** 自由文本：匹配文件名或 OCR 文本 */
  q?: string
  /** 仅匹配文件名（name: 前缀） */
  name?: string
  /** 仅匹配 OCR 文本（text: 前缀） */
  text?: string
  /** 捕获时间下限（date: 解析结果，unix ms） */
  since?: number
}

export interface ParsedShotQuery extends ShotSearchFilter {
  freeText: string
}

export function parseShotQuery(raw: string, now = new Date()): ParsedShotQuery {
  const out: ParsedShotQuery = { freeText: '' }
  const dayMs = 24 * 60 * 60 * 1000
  const startOfDay = (d: Date): number =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const consumed: string[] = []
  // 允许 `text: total`（冒号后带空格）：引号形态给多词值，裸词形态不吃空格
  const re = /(name|text|date):(?:\s*"([^"]*)"|\s+(\S+)|(\S+))/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    consumed.push(m[0])
    const key = m[1]!.toLowerCase()
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    if (key === 'name' && value) out.name = value
    else if (key === 'text' && value) out.text = value
    else if (key === 'date' && value) {
      const v = value.toLowerCase()
      if (v === 'today') out.since = startOfDay(now)
      else if (v === 'yesterday') out.since = startOfDay(new Date(now.getTime() - dayMs))
      else if (v === 'last week' || v === 'lastweek') out.since = now.getTime() - 7 * dayMs
      else consumed.pop() // 未知 date 值：还原为自由文本
    } else consumed.pop() // 空值前缀：还原为自由文本
  }
  let rest = raw
  for (const c of consumed) rest = rest.replace(c, ' ')
  const free = rest.trim().split(/\s+/).filter(Boolean)
  const q = free.join(' ')
  if (q) out.q = q
  out.freeText = q
  return out
}
