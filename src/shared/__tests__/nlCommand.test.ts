import { describe, expect, it } from 'vitest'
import { describeNlCommand, parseNlCommand } from '../nlCommand'

describe('E-19 自然语言受限指令', () => {
  it.each([
    ['找红色的猫', { kind: 'search', text: '红色的猫' }],
    ['搜索 蓝天 白云 图片', { kind: 'search', text: '蓝天 白云' }],
    ['筛选 最近一周', { kind: 'search', text: '最近一周' }],
    ['给选中素材评分 5 星', { kind: 'action', action: 'rate', value: 5 }],
    ['收藏', { kind: 'action', action: 'favorite' }],
    ['加标签 风景', { kind: 'action', action: 'tag', value: '风景' }],
    ['移动到 项目A', { kind: 'action', action: 'move', value: '项目A' }],
    ['删除', { kind: 'action', action: 'delete' }],
    ['导出', { kind: 'action', action: 'export' }],
    ['批量重命名', { kind: 'action', action: 'rename' }]
  ] as const)('%s → %j', (raw, expected) => {
    expect(parseNlCommand(raw)).toEqual(expected)
  })

  it('10 条里 8 条以上有明确动作/查询，未知不猜', () => {
    const samples = [
      '找红色的猫',
      '搜索 蓝天 白云 图片',
      '筛选 最近一周',
      '给选中素材评分 5 星',
      '收藏',
      '加标签 风景',
      '移动到 项目A',
      '删除',
      '导出',
      '批量重命名'
    ]
    const known = samples.filter((s) => parseNlCommand(s).kind !== 'unknown').length
    expect(known).toBe(10)
    expect(parseNlCommand('今天天气怎么样')).toEqual({ kind: 'unknown' })
  })

  it('描述文案不承诺未选中的批量执行', () => {
    expect(describeNlCommand({ kind: 'search', text: '红苹果' })).toBe('搜索：红苹果')
    expect(describeNlCommand({ kind: 'action', action: 'delete' })).toContain('需先选中')
  })
})
