import { describe, expect, it } from 'vitest'
import { sanitizeDragPaths } from '../dragPaths'

describe('B-24 原生拖出白名单', () => {
  const exists = (p: string): boolean => p.startsWith('/lib/')
  const registered = (p: string): boolean => /\/lib\/[ab]\.png$/.test(p)

  it('只放行存在且已登记的路径，保持顺序', () => {
    expect(
      sanitizeDragPaths(
        ['/lib/a.png', '/etc/passwd', '/lib/b.png', '/lib/missing.png'],
        exists,
        registered
      )
    ).toEqual(['/lib/a.png', '/lib/b.png'])
  })

  it('去重、过滤空值与非字符串、最多 20 条', () => {
    const many = Array.from({ length: 30 }, (_, i) => `/lib/a.png?${i}`)
    // 只有 a/b 算登记；重复路径只留一次
    expect(
      sanitizeDragPaths(['/lib/a.png', '/lib/a.png', '', null, 42], exists, registered)
    ).toEqual(['/lib/a.png'])
    expect(
      sanitizeDragPaths(
        many,
        () => true,
        () => true
      )
    ).toHaveLength(20)
  })

  it('非数组返回空，不抛', () => {
    expect(sanitizeDragPaths(null, exists, registered)).toEqual([])
    expect(sanitizeDragPaths('/lib/a.png', exists, registered)).toEqual([])
  })
})
