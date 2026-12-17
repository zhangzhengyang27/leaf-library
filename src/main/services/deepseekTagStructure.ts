/**
 * 标签体系整理建议（合并 / 分组 / 改名）：只依据标签名本身判断，返回建议不落库。
 */
import { tagRepository } from '../db/repos/TagRepository'
import { chat } from './deepseekClient'

export interface TagSuggestion {
  kind: 'merge' | 'parent' | 'rename'
  /** 被改动的标签名（merge/rename 的源、parent 的子） */
  from: string
  /** 保留名 / 新名 / 父标签名 */
  to: string
  reason: string
}

export type TagSuggestionResult =
  | { ok: true; suggestions: TagSuggestion[] }
  | { ok: false; error: string }

const SUGGESTION_LIMIT = 10

/**
 * 让模型看标签字典（名称 + 使用张数）给出合并/分组/改名的整理建议。
 *
 * 只依据标签名本身判断——模型看不到图片，任何「这张图其实是猫」的推断都是编的。
 * 返回的是建议，不自动落库：合并与改名会动到全局字典，必须人审。
 */
export async function suggestTagStructure(): Promise<TagSuggestionResult> {
  const rows = tagRepository.all()
  if (rows.length < 3) return { ok: false, error: '标签太少（少于 3 个），没有可整理的体系' }
  const byName = new Map(rows.map((r) => [r.name.toLowerCase(), r]))
  const lines = rows
    .slice(0, 200)
    .map((r) => `${r.name}（${r.usage_count} 张${r.parent_id ? '，已属某分组' : ''}）`)

  const result = await chat([
    {
      role: 'system',
      content:
        '你在整理素材库的标签体系，只依据标签名本身判断，不要臆测图片内容。' +
        '输出严格 JSON：{"merges":[{"from":"被合并标签","to":"保留的标签名"}],' +
        '"parents":[{"child":"子标签","parent":"分组标签"}],' +
        '"renames":[{"from":"现名","to":"建议名"}]}，' +
        '三类合计不超过 10 条，每条附 reason（不超过 20 字）。没有值得整理的就返回空数组。'
    },
    { role: 'user', content: `标签清单：\n${lines.join('\n')}` }
  ])
  if (!result.ok) return result

  const obj = parseJsonLoose(result.text) as {
    merges?: unknown
    parents?: unknown
    renames?: unknown
  } | null
  if (!obj) return { ok: false, error: `返回的不是约定结构：${result.text.slice(0, 80)}` }

  const suggestions: TagSuggestion[] = []
  const nameOf = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim() : null
  const reasonOf = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 40) : '')
  const add = (kind: TagSuggestion['kind'], from: string, to: string, reason: string): void => {
    if (suggestions.length >= SUGGESTION_LIMIT) return
    suggestions.push({ kind, from, to, reason })
  }

  for (const m of asList(obj.merges)) {
    // 合并要求两端都是已有标签：目标名不存在时 mergeTags 会把源改名，语义就成了改名，
    // 那是 rename 一类该干的事，混在这里会让「合并」按钮做出改名效果
    const a = byName.get(nameOf(m.from)?.toLowerCase() ?? '')
    const b = byName.get(nameOf(m.to)?.toLowerCase() ?? '')
    if (a && b && a.id !== b.id) add('merge', a.name, b.name, reasonOf(m.reason))
  }
  for (const m of asList(obj.parents)) {
    const child = byName.get(nameOf(m.child)?.toLowerCase() ?? '')
    const parent = byName.get(nameOf(m.parent)?.toLowerCase() ?? '')
    if (child && parent && child.id !== parent.id && child.parent_id !== parent.id)
      add('parent', child.name, parent.name, reasonOf(m.reason))
  }
  for (const m of asList(obj.renames)) {
    const a = byName.get(nameOf(m.from)?.toLowerCase() ?? '')
    const to = nameOf(m.to)
    // 改名目标必须是「还没有这个名字」——撞名等于合并，不该走改名通道
    if (a && to && !byName.get(to.toLowerCase()) && to !== a.name)
      add('rename', a.name, to, reasonOf(m.reason))
  }
  return { ok: true, suggestions }
}

function asList(v: unknown): Array<Record<string, unknown>> {
  return Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []
}

/** 剥 ```json 围栏后取第一个对象 */
function parseJsonLoose(raw: string): unknown {
  const stripped = raw
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(stripped.slice(start, end + 1))
  } catch {
    return null
  }
}