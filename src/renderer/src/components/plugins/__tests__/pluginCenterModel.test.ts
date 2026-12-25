import { describe, expect, it } from 'vitest'
import type { InstalledFrondPlugin } from '@shared/frond/wire/plugins'
import { describeLauncherPermissions, filterLauncherPlugins } from '../pluginCenterModel'

function plugin(
  over: Partial<InstalledFrondPlugin> & { id: string; name: string }
): InstalledFrondPlugin {
  return {
    version: '1.0.0',
    description: '',
    main: 'index.html',
    commands: [],
    permissions: [],
    enabled: true,
    rootDir: `/plugins/${over.id}`,
    ...over
  }
}

const PLUGINS: InstalledFrondPlugin[] = [
  plugin({
    id: 'com.frond.base64',
    name: 'Base64 编解码',
    description: '编码与解码',
    commands: [{ code: 'encode', title: 'Base64 编码', description: '编码为 Base64' }],
    enabled: false
  }),
  plugin({
    id: 'com.frond.uuid',
    name: 'UUID 生成',
    description: '生成唯一标识',
    commands: [{ code: 'gen', title: '生成 UUID' }]
  }),
  plugin({
    id: 'com.frond.jsonfmt',
    name: 'JSON 格式化',
    description: 'JSON 校验与美化',
    commands: [{ code: 'fmt', title: '格式化 JSON' }]
  })
]

describe('pluginCenterModel · 启动器插件', () => {
  it('权限说明：已映射中文、未知权限保留原文、空数组提示无敏感权限', () => {
    expect(describeLauncherPermissions([])).toBe('无敏感权限')
    expect(describeLauncherPermissions(['clipboard.read', 'clipboard.write', 'net'])).toBe(
      '读取剪贴板、写入剪贴板、访问网络'
    )
    expect(describeLauncherPermissions(['custom.perm'])).toBe('custom.perm')
  })

  it('过滤：按名称/id/描述/命令标题与 code 命中，大小写不敏感', () => {
    expect(filterLauncherPlugins(PLUGINS, 'base64', 'all').map((p) => p.id)).toEqual([
      'com.frond.base64'
    ])
    expect(filterLauncherPlugins(PLUGINS, 'UUID', 'all').map((p) => p.id)).toEqual([
      'com.frond.uuid'
    ])
    expect(filterLauncherPlugins(PLUGINS, 'gen', 'all').map((p) => p.id)).toEqual([
      'com.frond.uuid'
    ])
    expect(filterLauncherPlugins(PLUGINS, '美化', 'all').map((p) => p.id)).toEqual([
      'com.frond.jsonfmt'
    ])
    expect(filterLauncherPlugins(PLUGINS, '不存在', 'all')).toEqual([])
  })

  it('状态筛选 + 排序：启用的在前，同组按中文名称序', () => {
    expect(filterLauncherPlugins(PLUGINS, '', 'enabled').map((p) => p.id)).toEqual([
      'com.frond.jsonfmt',
      'com.frond.uuid'
    ])
    expect(filterLauncherPlugins(PLUGINS, '', 'disabled').map((p) => p.id)).toEqual([
      'com.frond.base64'
    ])
    const all = filterLauncherPlugins(PLUGINS, '', 'all').map((p) => p.id)
    expect(all[0]).toBe('com.frond.jsonfmt')
    expect(all[all.length - 1]).toBe('com.frond.base64')
  })
})
