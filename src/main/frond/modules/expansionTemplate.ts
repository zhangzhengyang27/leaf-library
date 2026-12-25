/**
 * Frond · 片段扩展动态占位符（纯函数，可单测）
 *
 * 对标 Raycast Dynamic Placeholders 的常用子集：
 * {date} → 2026-09-06 · {time} → 14:30 · {datetime} → 组合 · {clipboard} → 当前剪贴板文本
 * {date:YYYY年MM月DD日 +7d} / {time:HH:mm -30m} 支持格式与偏移；{cursor} 指定展开后光标位；
 * {{param}} 为运行期向用户询问的动态参数；未知占位符原样保留（不吞用户的字面文本）。
 */

export interface ExpansionTemplateContext {
  now: Date
  /** {clipboard} 求值时才调用（无占位符不读剪贴板） */
  clipboardText: () => string
}

/** HTML → 纯文本（富文本片段的剪贴板 text 回退格式） */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 按 dayjs 风格 token 格式化日期时间：YYYY/YY/MM/M/DD/D/HH/H/hh/h/mm/m/ss/s/A/a */
export function formatDate(date: Date, format: string): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const h = date.getHours()
  const h12 = h % 12 === 0 ? 12 : h % 12
  const map: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    YY: String(date.getFullYear()).slice(-2),
    MM: pad(date.getMonth() + 1),
    M: String(date.getMonth() + 1),
    DD: pad(date.getDate()),
    D: String(date.getDate()),
    HH: pad(h),
    H: String(h),
    hh: pad(h12),
    h: String(h12),
    mm: pad(date.getMinutes()),
    m: String(date.getMinutes()),
    ss: pad(date.getSeconds()),
    s: String(date.getSeconds()),
    A: h < 12 ? 'AM' : 'PM',
    a: h < 12 ? 'am' : 'pm'
  }
  // 长 token 优先，避免 YY 先吃掉 YYYY 的前两位
  return format.replace(/YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|A|a/g, (t) => map[t] ?? t)
}

export function renderExpansionTemplate(text: string, ctx: ExpansionTemplateContext): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const date = `${ctx.now.getFullYear()}-${pad(ctx.now.getMonth() + 1)}-${pad(ctx.now.getDate())}`
  const time = `${pad(ctx.now.getHours())}:${pad(ctx.now.getMinutes())}`
  let clipboardValue: string | null = null
  return text
    .replace(/\{date:([^}]+)\}/g, (_full, part: string) => {
      const { format, offset } = splitFormatOffset(part)
      return formatDate(offset ? shiftDate(ctx.now, offset.amount, offset.unit) : ctx.now, format)
    })
    .replace(/\{time:([^}]+)\}/g, (_full, part: string) => {
      const { format, offset } = splitFormatOffset(part)
      return formatDate(offset ? shiftDate(ctx.now, offset.amount, offset.unit) : ctx.now, format)
    })
    .replace(/\{date\s+([+-][^}]+)\}/g, (full, expr: string) => {
      const offset = parseDateOffset(expr)
      if (!offset) return full
      return formatDate(shiftDate(ctx.now, offset.amount, offset.unit), 'YYYY-MM-DD')
    })
    .replace(/\{time\s+([+-][^}]+)\}/g, (full, expr: string) => {
      const offset = parseDateOffset(expr)
      if (!offset) return full
      return formatDate(shiftDate(ctx.now, offset.amount, offset.unit), 'HH:mm')
    })
    .replaceAll('{datetime}', `${date} ${time}`)
    .replaceAll('{date}', date)
    .replaceAll('{time}', time)
    .replaceAll('{clipboard}', () => {
      if (clipboardValue === null) clipboardValue = ctx.clipboardText()
      return clipboardValue
    })
}

/** 日期/时间偏移单位：d 天 · w 周 · M 月 · y 年 · h 时 · m 分（大小写敏感：M 月 m 分） */
export type DateOffsetUnit = 'd' | 'w' | 'M' | 'y' | 'h' | 'm'

/** 解析偏移表达式（纯函数）：`+7d` / `-30m`；非法返回 null */
export function parseDateOffset(expr: string): { amount: number; unit: DateOffsetUnit } | null {
  const m = /^([+-]\d+)\s*(d|w|M|y|h|m)$/.exec(expr.trim())
  if (!m) return null
  return { amount: Number(m[1]), unit: m[2] as DateOffsetUnit }
}

/** 对 Date 应用偏移（纯函数，不改动入参） */
export function shiftDate(date: Date, amount: number, unit: DateOffsetUnit): Date {
  const d = new Date(date.getTime())
  switch (unit) {
    case 'd':
      d.setDate(d.getDate() + amount)
      break
    case 'w':
      d.setDate(d.getDate() + amount * 7)
      break
    case 'M':
      d.setMonth(d.getMonth() + amount)
      break
    case 'y':
      d.setFullYear(d.getFullYear() + amount)
      break
    case 'h':
      d.setHours(d.getHours() + amount)
      break
    case 'm':
      d.setMinutes(d.getMinutes() + amount)
      break
  }
  return d
}

/** 从 `{date:` 捕获串里剥出尾部偏移（`YYYY-MM-DD +7d` → format + +7d） */
export function splitFormatOffset(part: string): {
  format: string
  offset: { amount: number; unit: DateOffsetUnit } | null
} {
  const m = /^(.*?)\s+([+-]\d+)\s*([dwMyhm])$/.exec(part.trim())
  if (!m) return { format: part.trim(), offset: null }
  const offset = parseDateOffset(`${m[2]}${m[3]}`)
  return offset ? { format: m[1]!, offset } : { format: part.trim(), offset: null }
}

/**
 * 渲染 + 定位 `{cursor}`：按 {cursor} 切成两半分别渲染，前半码点数即光标位；
 * 多个 {cursor} 只认第一个。
 */
export function renderExpansionWithCursor(
  text: string,
  ctx: ExpansionTemplateContext
): { text: string; cursorIndex: number | null } {
  const MARK = '{cursor}'
  const at = text.indexOf(MARK)
  if (at < 0) return { text: renderExpansionTemplate(text, ctx), cursorIndex: null }
  const head = renderExpansionTemplate(text.slice(0, at), ctx)
  const tail = renderExpansionTemplate(text.slice(at + MARK.length), ctx)
  return { text: head + tail, cursorIndex: [...head].length }
}

/** 提取用户输入动态参数（{{paramName}}），返回去重后的参数名（按出现顺序） */
export function extractDynamicParams(text: string): string[] {
  const regex = /\{\{([^}]+)\}\}/g
  const params: string[] = []
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const name = match[1]!.trim()
    if (name && !params.includes(name)) params.push(name)
  }
  return params
}

/** 替换用户输入动态参数；未提供的参数原样保留 */
export function applyDynamicParams(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{([^}]+)\}\}/g, (_full, name: string) => {
    const key = name.trim()
    return values[key] !== undefined ? values[key] : `{{${key}}}`
  })
}
