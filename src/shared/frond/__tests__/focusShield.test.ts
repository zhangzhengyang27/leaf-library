import { describe, it, expect } from 'vitest'
import {
  DEFAULT_SHIELD_CONFIG,
  enforcementFor,
  extractDomain,
  matchesBlocklist,
  matchesWebsiteBlocklist,
  mergeShieldConfig,
  normalizeShieldMode,
  parseShieldListText,
  sanitizeShieldList
} from '../focusShield'

describe('focusShield 纯逻辑', () => {
  it('normalizeShieldMode 只认 hide / quit，其余退回 remind', () => {
    expect(normalizeShieldMode('hide')).toBe('hide')
    expect(normalizeShieldMode('quit')).toBe('quit')
    expect(normalizeShieldMode('remind')).toBe('remind')
    expect(normalizeShieldMode('unknown')).toBe('remind')
    expect(normalizeShieldMode(undefined)).toBe('remind')
  })

  it('enforcementFor 只对应用命中生效，网站命中恒为 none', () => {
    expect(enforcementFor('hide', 'app')).toBe('hide')
    expect(enforcementFor('quit', 'app')).toBe('quit')
    expect(enforcementFor('remind', 'app')).toBe('none')
    expect(enforcementFor('hide', 'website')).toBe('none')
    expect(enforcementFor('quit', 'website')).toBe('none')
  })

  it('sanitizeShieldList 去空、去重（大小写不敏感）并限制上限', () => {
    expect(sanitizeShieldList([' Chrome ', '', 'chrome', 'Steam', 42])).toEqual(['Chrome', 'Steam'])
    expect(sanitizeShieldList([], 50)).toEqual([])
    expect(sanitizeShieldList(null)).toEqual([])
    const many = Array.from({ length: 80 }, (_, i) => `app-${i}`)
    expect(sanitizeShieldList(many)).toHaveLength(50)
  })

  it('parseShieldListText 支持换行、中英文逗号与分号', () => {
    expect(parseShieldListText('Chrome\n steam，YouTube, youtube；bilibili')).toEqual([
      'Chrome',
      'steam',
      'YouTube',
      'bilibili'
    ])
    expect(parseShieldListText('  ,,\n ')).toEqual([])
  })

  it('mergeShieldConfig 白名单合并，非法字段保持原值', () => {
    const next = mergeShieldConfig(DEFAULT_SHIELD_CONFIG, {
      enabled: true,
      apps: [' chrome ', ''],
      mode: 'bogus',
      websites: 'not-array',
      extra: 'ignored'
    })
    expect(next).toEqual({ enabled: true, apps: ['chrome'], websites: [], mode: 'remind' })
    const kept = mergeShieldConfig(next, {})
    expect(kept).toEqual(next)
  })

  it('应用名片段匹配大小写不敏感', () => {
    expect(matchesBlocklist('Google Chrome', ['chrome', 'steam'])).toBe('chrome')
    expect(matchesBlocklist('Code', ['chrome'])).toBeNull()
    expect(matchesBlocklist('Code', [''])).toBeNull()
  })

  it('网站匹配同时检查域名与完整 URL', () => {
    expect(extractDomain('https://www.YouTube.com/watch?v=1')).toBe('www.youtube.com')
    expect(extractDomain('bilibili.com/video')).toBe('bilibili.com')
    expect(matchesWebsiteBlocklist('https://www.youtube.com/watch?v=1', ['youtube.com'])).toBe(
      'youtube.com'
    )
    expect(matchesWebsiteBlocklist('https://example.com/redirect/youtube', ['youtube'])).toBe(
      'youtube'
    )
    expect(matchesWebsiteBlocklist('https://example.com', ['youtube.com'])).toBeNull()
  })
})
