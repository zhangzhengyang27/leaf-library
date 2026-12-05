import { describe, expect, it } from 'vitest'
import type { MenuItem } from '@composables/useContextMenu'
import { buildRecentItems, flattenLeafItems, splitMoreItems } from '../contextMenuSections'

const items: MenuItem[] = [
  { key: 'open', label: '打开' },
  { key: 'd1', divider: true },
  {
    key: 'copy-more',
    label: '复制…',
    children: [
      { key: 'copy', label: '复制文件' },
      { key: 'copy-path', label: '复制路径' }
    ]
  },
  { key: 'favorite', label: '收藏' },
  { key: 'rate-row', label: '评分', stars: 0 },
  { key: 'delete', label: '删除', danger: true }
]

describe('G-03 右键菜单分组', () => {
  it('flattenLeafItems 展开子菜单并归一化回调 key，跳过分隔线/星级行', () => {
    expect(flattenLeafItems(items).map((i) => i.key)).toEqual([
      'open',
      'sub:copy-more:copy',
      'sub:copy-more:copy-path',
      'favorite',
      'delete'
    ])
  })

  it('buildRecentItems 按最近顺序去重，缺失项跳过', () => {
    expect(
      buildRecentItems(items, ['favorite', 'missing', 'sub:copy-more:copy', 'favorite']).map(
        (i) => i.label
      )
    ).toEqual(['收藏', '复制文件'])
  })

  it('splitMoreItems 只搬叶子项，并压掉首尾/连续分隔线', () => {
    const { main, more } = splitMoreItems(items, ['favorite', 'delete'])
    expect(more.map((i) => i.key)).toEqual(['favorite', 'delete'])
    expect(main.map((i) => i.key)).toEqual(['open', 'd1', 'copy-more', 'rate-row'])
    const tail = splitMoreItems(
      [
        { key: 'a', label: 'A' },
        { key: 'd', divider: true },
        { key: 'b', label: 'B' }
      ],
      ['b']
    )
    expect(tail.main.map((i) => i.key)).toEqual(['a'])
  })
})
