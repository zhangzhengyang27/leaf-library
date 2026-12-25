import { describe, expect, it } from 'vitest'
import { SETTINGS_ITEM_INDEX, searchSettingsItems } from '../settingsItemIndex'

describe('偏好设置项搜索', () => {
  it('空查询不返回结果', () => {
    expect(searchSettingsItems('')).toEqual([])
    expect(searchSettingsItems('   ')).toEqual([])
  })

  it('按中文标题与同义词命中对应页签', () => {
    expect(searchSettingsItems('备份').map((i) => i.anchor)).toContain('settings-backup')
    expect(searchSettingsItems('遥测').map((i) => i.tab)).toContain('privacy')
    expect(searchSettingsItems('令牌').map((i) => i.tab)).toContain('mcp')
    expect(searchSettingsItems('快捷链接').map((i) => i.tab)).toContain('frond')
  })

  it('英文关键词大小写不敏感', () => {
    expect(searchSettingsItems('MCP').length).toBeGreaterThanOrEqual(2)
    expect(searchSettingsItems('DeepSeek').map((i) => i.tab)).toContain('ai')
  })

  it('索引里的页签 id 都在已知页签集合内', () => {
    const tabs = new Set([
      'general',
      'sidebar',
      'control',
      'shortcuts',
      'screenshot',
      'notification',
      'privacy',
      'autoimport',
      'ai',
      'mcp',
      'plugins',
      'frond',
      'clip',
      'developer'
    ])
    for (const item of SETTINGS_ITEM_INDEX) {
      expect(tabs.has(item.tab), item.id).toBe(true)
      expect(item.id.length).toBeGreaterThan(0)
    }
    const ids = SETTINGS_ITEM_INDEX.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
