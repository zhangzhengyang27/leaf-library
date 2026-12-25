/**
 * 启动器搜索用的轻量模糊匹配：子序列命中 + 连续字符加分 + 前缀加分。
 * 中文文本额外提供全拼/首字母匹配，满足「输入首字母定位模块」的用法。
 */
import { pinyin } from 'pinyin-pro'

export interface FuzzyMatch {
  score: number
  matched: number[]
}

function subsequenceScore(needle: string, haystack: string): FuzzyMatch | null {
  if (!needle) return { score: 1, matched: [] }
  let score = 0
  let hi = 0
  let streak = 0
  const matched: number[] = []
  for (let ni = 0; ni < needle.length; ni++) {
    const ch = needle[ni]!
    const found = haystack.indexOf(ch, hi)
    if (found < 0) return null
    matched.push(found)
    if (found === hi && ni > 0) {
      streak += 1
      score += 4 + streak
    } else {
      streak = 0
      score += 1
    }
    if (found === 0) score += 3
    hi = found + 1
  }
  // 长度越短越靠前，避免长标题压过精准短标题
  score += Math.max(0, 6 - Math.floor(haystack.length / 16))
  return { score, matched }
}

function pinyinForms(text: string): string[] {
  if (!/[\u3400-\u9fff]/.test(text)) return []
  try {
    const full = pinyin(text, { toneType: 'none', type: 'array' }).join('').toLowerCase()
    const first = pinyin(text, { pattern: 'first', toneType: 'none', type: 'array' })
      .join('')
      .toLowerCase()
    return [full, first]
  } catch {
    return []
  }
}

export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 1, matched: [] }
  const lower = text.toLowerCase()
  const candidates = [lower, ...pinyinForms(text)]
  let best: FuzzyMatch | null = null
  for (const candidate of candidates) {
    const result = subsequenceScore(q, candidate)
    if (result && (!best || result.score > best.score)) best = result
  }
  return best
}

export function fuzzyRank<T>(query: string, items: T[], getText: (item: T) => string): T[] {
  const scored: Array<{ item: T; score: number; index: number }> = []
  items.forEach((item, index) => {
    const m = fuzzyMatch(query, getText(item))
    if (m) scored.push({ item, score: m.score, index })
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map((s) => s.item)
}
