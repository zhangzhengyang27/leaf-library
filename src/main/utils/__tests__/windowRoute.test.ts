// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isValidWindowRoute } from '../windowRoute'

describe('审查 2026-12-17 · create-new-window 路由白名单', () => {
  it('放行现有调用形态：/photos?boot-view=...', () => {
    expect(isValidWindowRoute('/photos?boot-view=all')).toBe(true)
    expect(isValidWindowRoute('/photos?boot-view=%E5%85%A8%E9%83%A8')).toBe(true)
    expect(isValidWindowRoute('settings')).toBe(true)
  })

  it('拒绝非字符串、空串、空白与可疑字符/超长输入', () => {
    expect(isValidWindowRoute(null)).toBe(false)
    expect(isValidWindowRoute(123)).toBe(false)
    expect(isValidWindowRoute('')).toBe(false)
    expect(isValidWindowRoute('/photos?x=1 2')).toBe(false)
    expect(isValidWindowRoute('javascript:alert(1)')).toBe(false)
    expect(isValidWindowRoute('/photos#hash')).toBe(false)
    expect(isValidWindowRoute('x'.repeat(257))).toBe(false)
  })
})
