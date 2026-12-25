import { describe, expect, it } from 'vitest'
import { fuzzyMatch, fuzzyRank } from '../fuzzy'

describe('frond fuzzy search', () => {
  it('按子序列命中并优先连续/前缀', () => {
    expect(fuzzyMatch('sz', '设置')).toBeTruthy()
    const ranked = fuzzyRank('st', ['番茄钟', 'system', 'start'], (x) => x)
    expect(ranked[0]).toBe('start')
    expect(fuzzyRank('sz', ['番茄钟', '设置', '系统信息'], (x) => x)).toContain('设置')
  })

  it('支持中文首字母与全拼', () => {
    expect(fuzzyMatch('sz', '设置')).toBeTruthy()
    expect(fuzzyMatch('shezhi', '设置')).toBeTruthy()
    expect(fuzzyMatch('zzzz', '设置')).toBeNull()
  })

  it('空查询返回全部并保持原顺序', () => {
    expect(fuzzyRank('', ['a', 'b', 'c'], (x) => x)).toEqual(['a', 'b', 'c'])
  })
})
