import { describe, expect, it } from 'vitest'
import {
  compareSemver,
  isActionCommand,
  parsePluginForm,
  parsePluginView,
  sanitizeAlertRequest,
  sanitizePluginArguments,
  sanitizePluginContextActions,
  sanitizePluginOpenableUrl,
  sanitizePluginPreferences,
  sanitizePluginSearchItems
} from '../pluginProtocol'

describe('pluginProtocol 清洗与解析', () => {
  it('命令参数与 action 判定', () => {
    const args = sanitizePluginArguments([
      { name: 'q', type: 'text', placeholder: '查询' },
      { name: 'q', type: 'password' },
      { name: 'mode', type: 'dropdown', data: [{ title: '快', value: 'fast' }] },
      { name: 'empty', type: 'dropdown', data: [] },
      { name: 'x' },
      { name: 'over' }
    ])
    expect(args.map((a) => a.name)).toEqual(['q', 'mode', 'empty'])
    expect(args[1]?.type).toBe('dropdown')
    expect(args[2]?.type).toBe('text')
    expect(
      isActionCommand(
        [
          { code: 'a', mode: 'action' },
          { code: 'v', mode: 'view' }
        ],
        'a'
      )
    ).toBe(true)
    expect(isActionCommand([{ code: 'a', mode: 'action' }], 'v')).toBe(false)
    expect(isActionCommand([{ code: 'a', mode: 'action' }], null)).toBe(false)
  })

  it('偏好声明 fail-closed', () => {
    const prefs = sanitizePluginPreferences([
      { name: 'len', label: '长度', type: 'select', default: '8', options: ['8', '16'] },
      { name: 'badSelect', label: 'x', type: 'select', options: [] },
      { name: 'flag', label: '开关', type: 'checkbox', default: true },
      { name: 'secret', label: '密码', type: 'password' },
      { name: '', label: '无名', type: 'text' },
      { name: 'text', label: '文本', type: 'text', default: 'abc' }
    ])
    expect(prefs).toEqual([
      { name: 'len', label: '长度', type: 'select', default: '8', options: ['8', '16'] },
      { name: 'flag', label: '开关', type: 'checkbox', default: true },
      { name: 'text', label: '文本', type: 'text', default: 'abc' }
    ])
  })

  it('上下文动作与搜索条目清洗', () => {
    const ctx = sanitizePluginContextActions([
      {
        id: 'a',
        title: '总结',
        contexts: ['text', 'bogus'],
        prompt: '总结 {{selection}}',
        output: 'chat'
      },
      { id: 'a', title: '重复', contexts: ['text'], prompt: 'p' },
      { id: 'b', title: '无上下文', contexts: [], prompt: 'p' },
      { id: 'c', title: '', contexts: ['text'], prompt: 'p' }
    ])
    expect(ctx).toEqual([
      { id: 'a', title: '总结', contexts: ['text'], prompt: '总结 {{selection}}', output: 'chat' }
    ])
    const items = sanitizePluginSearchItems([
      {
        title: '汇率 100',
        subtitle: 'USD→CNY',
        keywords: ['汇率', 'usd', '汇率'],
        action: { label: '复制', type: 'copy', payload: '7.1' }
      },
      { title: '坏动作', action: { label: 'x', type: 'hack' } },
      { title: '' }
    ])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: '汇率 100', keywords: ['汇率', 'usd'] })
  })

  it('React 视图树与表单解析', () => {
    const list = parsePluginView({
      $t: 'list',
      sections: [
        {
          title: '常用',
          items: [
            {
              title: 'CNY → USD',
              subtitle: '1 CNY = 0.14 USD',
              accessories: ['收藏', { tag: '+2.1%', tone: 'success' }],
              actions: [{ label: '复制', type: 'copy', payload: '0.14', callbackId: 'cb1' }]
            },
            { title: '' }
          ]
        }
      ],
      items: [{ title: '直挂条目', actions: [] }]
    })
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      title: 'CNY → USD',
      section: '常用',
      actions: [{ label: '复制', type: 'copy', payload: '0.14', callbackId: 'cb1' }]
    })
    expect(list[1]?.title).toBe('直挂条目')

    const detail = parsePluginView({
      $t: 'detail',
      markdown: '# 标题',
      actions: [{ label: '继续', type: 'callback', callbackId: 'c2' }]
    })
    expect(detail[0]).toMatchObject({ title: '', detail: '# 标题', detailFormat: 'markdown' })
    expect(detail[0]?.actions[0]?.callbackId).toBe('c2')

    const form = parsePluginForm({
      $t: 'form',
      title: '自定义金额',
      submitLabel: '换算',
      submitId: 'submit-1',
      fields: [
        { id: 'amount', label: '金额', type: 'text', initial: '100' },
        { id: 'currency', label: '货币', type: 'select', options: ['USD', 'CNY'], initial: 'USD' },
        { id: 'favorite', label: '收藏', type: 'checkbox', initial: true },
        { id: 'badSelect', label: '无选项', type: 'select', options: [] }
      ]
    })
    expect(form).toMatchObject({ title: '自定义金额', submitLabel: '换算', submitId: 'submit-1' })
    expect(form?.fields.map((f) => [f.key, f.type])).toEqual([
      ['amount', 'text'],
      ['currency', 'select'],
      ['favorite', 'checkbox'],
      ['badSelect', 'text']
    ])
    expect(parsePluginForm({ $t: 'form', fields: [] })).toBeNull()
  })

  it('URL / Alert 清洗与版本比较', () => {
    expect(sanitizePluginOpenableUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(sanitizePluginOpenableUrl('mailto:a@b.com')).toBe('mailto:a@b.com')
    expect(sanitizePluginOpenableUrl('file:///etc/passwd')).toBeNull()
    expect(sanitizePluginOpenableUrl('javascript:alert(1)')).toBeNull()
    const alert = sanitizeAlertRequest({
      title: '确认',
      message: '继续？',
      actions: [
        { id: 'ok', title: '好', style: 'destructive' },
        { id: 'ok', title: '重复' },
        { id: 'cancel', title: '取消', style: 'cancel' }
      ]
    })
    expect(alert).toEqual({
      title: '确认',
      message: '继续？',
      actions: [
        { id: 'ok', title: '好', style: 'destructive' },
        { id: 'cancel', title: '取消', style: 'cancel' }
      ]
    })
    expect(sanitizeAlertRequest({ message: '   ' })).toBeNull()
    expect(compareSemver('2.0.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0)
    expect(compareSemver('1.0.0', '1.0.1')).toBeLessThan(0)
  })
})
