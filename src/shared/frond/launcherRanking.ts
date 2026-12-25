/**
 * 启动器搜索排序：别名命中 + 频次/新近加权（对齐 Frond useUsageBoost 口径）。
 *
 * - 别名精确命中（忽略大小写）优先于普通模糊命中；
 * - 新近：最近使用 rank 0 → +40，每降一名 -4，最低 0；
 * - 频次：log2(useCount) * 6，上限 +30（约 16 次饱和，避免单一模块霸榜）。
 */
import { fuzzyMatch } from './fuzzy'
import type { UsageStat } from './wire/launcher'

export interface LauncherRankOptions<T> {
  /** 主文本（标题 + 副标题/提示） */
  text: (item: T) => string
  /** 可选别名列表 */
  aliases?: (item: T) => readonly string[]
  /** 使用统计 key（缺省不参与加权） */
  usageKey?: (item: T) => string
  /** 由 computeUsageBoosts 生成的加权表 */
  boosts?: Record<string, number>
}

const EXACT_ALIAS_SCORE = 500
const ALIAS_FUZZY_BONUS = 8

export function normalizeAlias(alias: string): string {
  return alias.trim().toLowerCase()
}

/** 计算 usage key → boost（0..70） */
export function computeUsageBoosts(stats: Record<string, UsageStat>): Record<string, number> {
  const sorted = Object.entries(stats).sort((a, b) => b[1].usedAt - a[1].usedAt)
  const boosts: Record<string, number> = {}
  sorted.forEach(([key, stat], rank) => {
    const recency = Math.max(0, 40 - rank * 4)
    const frequency = Math.min(30, Math.log2(Math.max(1, stat.useCount)) * 6)
    boosts[key] = recency + frequency
  })
  return boosts
}

export function rankLauncherItems<T>(
  query: string,
  items: readonly T[],
  opts: LauncherRankOptions<T>
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...items]

  const scored: Array<{ item: T; score: number; index: number }> = []
  items.forEach((item, index) => {
    let score = -Infinity
    const aliases = (opts.aliases?.(item) ?? []).map(normalizeAlias).filter(Boolean)
    if (aliases.includes(q)) {
      score = EXACT_ALIAS_SCORE
    } else {
      const textMatch = fuzzyMatch(q, opts.text(item))
      if (textMatch) score = textMatch.score
      for (const alias of aliases) {
        const m = fuzzyMatch(q, alias)
        if (m) score = Math.max(score, m.score + ALIAS_FUZZY_BONUS)
      }
    }
    if (!Number.isFinite(score)) return
    if (opts.usageKey && opts.boosts) {
      score += opts.boosts[opts.usageKey(item)] ?? 0
    }
    scored.push({ item, score, index })
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map((s) => s.item)
}
