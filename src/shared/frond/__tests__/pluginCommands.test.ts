import { describe, expect, it } from 'vitest'
import type { InstalledFrondPlugin } from '../wire/plugins'
import { buildPluginCommandEntries } from '../pluginCommands'
import { fuzzyRank } from '../fuzzy'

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

describe('pluginCommands · 启动器根搜索插件命令', () => {
  it('仅投影已启用插件；多命令逐一展开；无命令插件退化为单条', () => {
    const entries = buildPluginCommandEntries([
      plugin({
        id: 'com.frond.base64',
        name: 'Base64 编解码',
        description: '编码与解码',
        commands: [
          { code: 'encode', title: 'Base64 编码', description: '编码为 Base64' },
          { code: 'decode', title: 'Base64 解码', description: '解码为文本' }
        ]
      }),
      plugin({
        id: 'com.frond.off',
        name: '已停用插件',
        enabled: false,
        commands: [{ code: 'x', title: 'X' }]
      }),
      plugin({ id: 'com.frond.empty', name: '无命令插件', description: '只打开界面' })
    ])
    expect(entries.map((e) => e.key)).toEqual([
      'com.frond.base64:encode',
      'com.frond.base64:decode',
      'com.frond.empty:'
    ])
    expect(entries[0]).toMatchObject({
      pluginId: 'com.frond.base64',
      code: 'encode',
      title: 'Base64 编码',
      description: '编码为 Base64'
    })
    expect(entries[2]).toMatchObject({ code: null, title: '无命令插件', description: '只打开界面' })
  })

  it('可按命令标题 / 插件名 / 命令 code 模糊命中（含中文拼音）', () => {
    const entries = buildPluginCommandEntries([
      plugin({
        id: 'com.frond.base64',
        name: 'Base64 编解码',
        commands: [{ code: 'encode', title: 'Base64 编码' }]
      }),
      plugin({
        id: 'com.frond.uuid',
        name: 'UUID 生成',
        commands: [{ code: 'gen', title: '生成 UUID' }]
      })
    ])
    const text = (e: (typeof entries)[number]): string =>
      `${e.title} ${e.pluginName} ${e.code ?? ''} ${e.description}`
    expect(fuzzyRank('base64', entries, text).map((e) => e.key)).toEqual([
      'com.frond.base64:encode'
    ])
    expect(fuzzyRank('uuid', entries, text).map((e) => e.key)).toEqual(['com.frond.uuid:gen'])
    expect(fuzzyRank('gen', entries, text).map((e) => e.key)).toEqual(['com.frond.uuid:gen'])
    expect(fuzzyRank('shengcheng', entries, text).map((e) => e.key)).toEqual(['com.frond.uuid:gen'])
  })
})
