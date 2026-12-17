// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isInsideOrEqual, isStrictlyInside } from '../pathContainment'

describe('审查 2026-12-17 · 统一路径包含判定', () => {
  it('严格包含：自身不算、子路径算、越界不算', () => {
    expect(isStrictlyInside('/lib/images/a.png', '/lib')).toBe(true)
    expect(isStrictlyInside('/lib', '/lib')).toBe(false)
    expect(isStrictlyInside('/library/a.png', '/lib')).toBe(false)
    expect(isStrictlyInside('/lib/../etc/passwd', '/lib')).toBe(false)
  })

  it('含相等：自身与子路径都算', () => {
    expect(isInsideOrEqual('/lib', '/lib')).toBe(true)
    expect(isInsideOrEqual('/lib/a/b.png', '/lib')).toBe(true)
    expect(isInsideOrEqual('/lib2/a.png', '/lib')).toBe(false)
  })

  it('同级目录名以 .. 开头（..foo）不再被误判成越界', () => {
    expect(isStrictlyInside('/lib/..foo/a.png', '/lib')).toBe(true)
    expect(isInsideOrEqual('/lib/..foo', '/lib')).toBe(true)
  })

  it('Windows 盘符边界（仅在 win32 下相对路径跨盘返回绝对路径）', () => {
    if (process.platform !== 'win32') return
    expect(isStrictlyInside('D:\\other\\a.png', 'C:\\lib')).toBe(false)
    expect(isInsideOrEqual('C:\\lib\\a.png', 'C:\\lib')).toBe(true)
  })
})
