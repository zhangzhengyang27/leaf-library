import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  TOOL_CATEGORIES,
  TOOLS,
  getCategoryById,
  getToolById,
  resolveToolQuery,
  type ToolId
} from '../toolCatalog'
import { DEV_SCRIPT_GROUPS } from '../devScripts'

const SETTINGS_TABS = new Set([
  'general',
  'sidebar',
  'control',
  'shortcuts',
  'screenshot',
  'notification',
  'privacy',
  'autoimport',
  'ai',
  'plugins',
  'clip',
  'developer'
])

describe('工具箱目录', () => {
  it('工具 id 唯一且每个工具的分类有效', () => {
    const ids = TOOLS.map((tool) => tool.id)
    expect(new Set(ids).size).toBe(ids.length)
    const categoryIds = new Set(TOOL_CATEGORIES.map((cat) => cat.id))
    for (const tool of TOOLS) {
      expect(categoryIds.has(tool.category)).toBe(true)
      expect(tool.name.trim().length).toBeGreaterThan(0)
      expect(tool.description.trim().length).toBeGreaterThan(0)
      expect(tool.icon.trim().length).toBeGreaterThan(0)
    }
  })

  it('工具 id 与 toolCatalog 的联合类型保持同一份清单（防止漏注册）', () => {
    const expected: ToolId[] = [
      'duplicates',
      'actions',
      'batch-organize',
      'transform',
      'tags',
      'health',
      'history',
      'task-center',
      'batch-rename',
      'convert',
      'export',
      'metadata',
      'backup',
      'image-compress',
      'image-resize',
      'privacy-clean',
      'video-compress',
      'audio-convert',
      'extract-audio',
      'extract-frame',
      'video-to-gif',
      'screenshot',
      'bookmark',
      'clip',
      'autoimport',
      'eagle',
      'ai',
      'plugins',
      'stats',
      'migration',
      'developer',
      'scripts'
    ]
    expect(TOOLS.map((tool) => tool.id).sort()).toEqual([...expected].sort())
  })

  it('每个分类至少包含一个工具', () => {
    for (const cat of TOOL_CATEGORIES) {
      expect(TOOLS.some((tool) => tool.category === cat.id)).toBe(true)
    }
  })

  it('内嵌偏好设置页签必须是 SettingsView 支持的页签 id', () => {
    for (const tool of TOOLS) {
      if (!tool.settingsTab) continue
      expect(SETTINGS_TABS.has(tool.settingsTab)).toBe(true)
    }
  })

  it('复用偏好设置的六个工具都配置了对应 settingsTab', () => {
    const pairs = TOOLS.filter((tool) => tool.settingsTab).map((tool) => [
      tool.id,
      tool.settingsTab
    ])
    expect(pairs).toEqual([
      ['screenshot', 'screenshot'],
      ['clip', 'clip'],
      ['autoimport', 'autoimport'],
      ['ai', 'ai'],
      ['plugins', 'plugins'],
      ['developer', 'developer']
    ])
  })

  it('深链接 query 解析：合法工具 id 原样返回，其它值回退默认工具', () => {
    expect(resolveToolQuery('health')).toBe('health')
    expect(resolveToolQuery('duplicates')).toBe('duplicates')
    expect(resolveToolQuery('not-a-tool')).toBe(TOOLS[0].id)
    expect(resolveToolQuery(undefined)).toBe(TOOLS[0].id)
    expect(resolveToolQuery(42)).toBe(TOOLS[0].id)
  })

  it('getToolById / getCategoryById 对未知值有稳定回退', () => {
    expect(getToolById('scripts').id).toBe('scripts')
    expect(getToolById('unknown' as ToolId).id).toBe(TOOLS[0].id)
    expect(getCategoryById('developer').label).toBe('诊断与开发')
  })
})

describe('开发者脚本速查与 scripts/ 目录同步', () => {
  it('脚本名称在分组内唯一', () => {
    const names = DEV_SCRIPT_GROUPS.flatMap((group) => group.scripts.map((s) => s.name))
    expect(new Set(names).size).toBe(names.length)
  })

  it('scripts/ 顶层脚本都已在工具页速查表登记', () => {
    const scriptsDir = join(process.cwd(), 'scripts')
    const actual = readdirSync(scriptsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name.replace(/\.(mjs|sh|py)$/, ''))
      .sort()
    const documented = DEV_SCRIPT_GROUPS.flatMap((group) =>
      group.scripts.map((script) => script.name)
    ).sort()
    expect(documented).toEqual(actual)
  })

  it('每条脚本速查都有非空命令与描述', () => {
    for (const group of DEV_SCRIPT_GROUPS) {
      expect(group.scripts.length).toBeGreaterThan(0)
      for (const script of group.scripts) {
        expect(script.command.trim().length).toBeGreaterThan(0)
        expect(script.description.trim().length).toBeGreaterThan(0)
      }
    }
  })
})
