/**
 * Leaf × Frond · Daily Brief（定时简报）
 *
 * 默认完全本地渲染：按模板把日历/提醒/专注/笔记拼成 Markdown，不联网。
 * 动作显式 useAI: true 才把上下文交给当前 AI Provider。
 */
import type {
  AIDigestAction,
  DigestContext,
  DigestEvent,
  DigestFocus,
  DigestNote,
  DigestReminder,
  DigestSource
} from '@shared/frond/automation'

export interface DigestDeps {
  now(): number
  calendar(): Promise<DigestEvent[]>
  reminders(): DigestReminder[]
  focus(): DigestFocus
  notes(sinceMs: number): DigestNote[]
}

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function endOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

export function digestRange(
  template: AIDigestAction['template'],
  now: number
): { from: number; to: number } {
  if (template === 'weekly') {
    return { from: startOfDay(now) - 6 * 86_400_000, to: endOfDay(now) }
  }
  return { from: startOfDay(now), to: endOfDay(now) }
}

export async function collectDigestContext(
  action: Pick<AIDigestAction, 'template' | 'sources'>,
  deps: DigestDeps
): Promise<DigestContext> {
  const now = deps.now()
  const { from, to } = digestRange(action.template, now)
  const warnings: string[] = []
  const ctx: DigestContext = {
    generatedAt: now,
    range: { from, to },
    calendar: [],
    reminders: [],
    focus: null,
    notes: [],
    warnings
  }
  const has = (s: DigestSource): boolean => action.sources.includes(s)

  if (has('calendar')) {
    try {
      ctx.calendar = (await deps.calendar())
        .filter((e) => e.endMs >= from && e.startMs <= to)
        .sort((a, b) => a.startMs - b.startMs)
        .slice(0, 30)
    } catch (error) {
      warnings.push(`日历未读取：${(error as Error).message}`)
    }
  }
  if (has('reminders')) {
    try {
      ctx.reminders = deps
        .reminders()
        .filter((r) => !r.completed)
        .sort((a, b) => (a.dueAt ?? a.remindAt ?? 0) - (b.dueAt ?? b.remindAt ?? 0))
        .slice(0, 30)
    } catch (error) {
      warnings.push(`提醒未读取：${(error as Error).message}`)
    }
  }
  if (has('focus')) {
    try {
      ctx.focus = deps.focus()
    } catch (error) {
      warnings.push(`专注统计未读取：${(error as Error).message}`)
    }
  }
  if (has('notes')) {
    try {
      ctx.notes = deps
        .notes(from)
        .filter((n) => n.updatedAt >= from)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 12)
    } catch (error) {
      warnings.push(`笔记未读取：${(error as Error).message}`)
    }
  }
  return ctx
}

const pad = (n: number): string => String(n).padStart(2, '0')

function time(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function dateLabel(ms: number): string {
  const d = new Date(ms)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 周${'日一二三四五六'[d.getDay()]}`
}

function focusLine(f: DigestFocus | null): string[] {
  if (!f) return []
  const parts: string[] = []
  if (f.today) parts.push(`今日 ${f.today} 个番茄`)
  if (f.week) parts.push(`本周 ${f.week} 个`)
  if (f.month) parts.push(`本月 ${f.month} 个`)
  return ['## 专注', parts.length ? parts.join(' · ') : '暂无专注记录', '']
}

export function renderDigest(
  action: AIDigestAction,
  ctx: DigestContext
): { title: string; markdown: string } {
  const day = dateLabel(ctx.generatedAt)
  const title =
    action.template === 'morning'
      ? `今日简报 · ${day}`
      : action.template === 'evening'
        ? `今日复盘 · ${day}`
        : action.template === 'weekly'
          ? `本周回顾 · ${day}`
          : `简报 · ${day}`
  const lines: string[] = [`# ${title}`, '']
  if (action.prompt) lines.push(`> ${action.prompt}`, '')
  for (const w of ctx.warnings) lines.push(`> ⚠️ ${w}`, '')

  if (action.sources.includes('calendar')) {
    lines.push('## 日程')
    if (ctx.calendar.length === 0) lines.push('今天没有日程。')
    for (const e of ctx.calendar) {
      lines.push(`- ${e.allDay ? '全天' : `${time(e.startMs)}–${time(e.endMs)}`} ${e.title}`)
    }
    lines.push('')
  }
  if (action.sources.includes('reminders')) {
    lines.push('## 提醒')
    if (ctx.reminders.length === 0) lines.push('没有未完成的提醒。')
    for (const r of ctx.reminders) {
      const due = r.dueAt ?? r.remindAt
      lines.push(`- ${due ? `${time(due)} ` : ''}${r.title}`)
    }
    lines.push('')
  }
  if (action.sources.includes('focus')) lines.push(...focusLine(ctx.focus))
  if (action.sources.includes('notes')) {
    lines.push('## 最近笔记')
    if (ctx.notes.length === 0) lines.push('这段时间没有更新笔记。')
    for (const n of ctx.notes) lines.push(`- ${n.title || '无标题'}`)
    lines.push('')
  }
  return { title, markdown: lines.join('\n').trimEnd() + '\n' }
}

export function digestAiPrompt(action: AIDigestAction, ctx: DigestContext): string {
  return [
    '你是简报助手。只根据下面给出的数据写一份中文简报，不要补造日程、提醒或数字；',
    '数据为空就直说“没有”。输出 Markdown，包含标题与分节。',
    action.prompt ? `用户额外要求：${action.prompt}` : '',
    '',
    JSON.stringify(ctx)
  ]
    .filter(Boolean)
    .join('\n')
}
