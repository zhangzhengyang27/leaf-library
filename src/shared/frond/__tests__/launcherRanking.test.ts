import { describe, expect, it } from 'vitest'
import { computeUsageBoosts, normalizeAlias, rankLauncherItems } from '../launcherRanking'
import type { UsageStat } from '../wire/launcher'

interface Item {
  id: string
  title: string
  aliases: string[]
}

describe('launcherRanking', () => {
  it('normalizes alias input', () => {
    expect(normalizeAlias('  Ch  ')).toBe('ch')
  })

  it('ranks exact alias hit above title fuzzy hit', () => {
    const items: Item[] = [
      { id: 'chrome', title: 'Chrome 标签页', aliases: [] },
      { id: 'clipboard', title: '剪贴板历史', aliases: ['ch'] }
    ]
    const ranked = rankLauncherItems('CH', items, {
      text: (i) => i.title,
      aliases: (i) => i.aliases
    })
    expect(ranked.map((i) => i.id)).toEqual(['clipboard', 'chrome'])
  })

  it('supports fuzzy alias matching', () => {
    const items: Item[] = [
      { id: 'snippets', title: '代码片段', aliases: ['code-snip'] },
      { id: 'notes', title: '笔记', aliases: [] }
    ]
    const ranked = rankLauncherItems('cs', items, {
      text: (i) => i.title,
      aliases: (i) => i.aliases
    })
    expect(ranked.map((i) => i.id)).toEqual(['snippets'])
  })

  it('computes recency + frequency boosts like Frond usage boost', () => {
    const stats: Record<string, UsageStat> = {
      newer: { useCount: 16, usedAt: 300 },
      older: { useCount: 1, usedAt: 200 }
    }
    const boosts = computeUsageBoosts(stats)
    // rank0: 40 + min(30, log2(16)*6=24) = 64
    expect(boosts.newer).toBe(64)
    // rank1: 36 + 0 = 36
    expect(boosts.older).toBe(36)
  })

  it('caps frequency boost at 30 and recency at 0 for deep ranks', () => {
    const stats: Record<string, UsageStat> = {}
    for (let i = 0; i < 12; i++) stats[`k${i}`] = { useCount: 1000, usedAt: 1000 - i }
    const boosts = computeUsageBoosts(stats)
    expect(boosts.k0).toBe(70)
    expect(boosts.k10).toBe(30)
  })

  it('uses usage boosts to reorder equal fuzzy matches', () => {
    const items: Item[] = [
      { id: 'a', title: '设置面板', aliases: [] },
      { id: 'b', title: '设置面板', aliases: [] }
    ]
    const boosts = computeUsageBoosts({
      b: { useCount: 4, usedAt: 500 },
      a: { useCount: 1, usedAt: 400 }
    })
    const ranked = rankLauncherItems('设置', items, {
      text: (i) => i.title,
      aliases: (i) => i.aliases,
      usageKey: (i) => i.id,
      boosts
    })
    expect(ranked.map((i) => i.id)).toEqual(['b', 'a'])
  })
})
