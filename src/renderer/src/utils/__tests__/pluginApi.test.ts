/**
 * M-07：插件 host API 网关。只测纯校验，不挂 Vue/iframe。
 */
import { describe, expect, it } from 'vitest'
import {
  normalizeTagArgs,
  pluginConnectSrc,
  validatePluginApiRequest,
  type PluginApiRequest
} from '../pluginApi'

const req = (method: string, args?: unknown): PluginApiRequest => ({
  type: 'leaf:api',
  id: 1,
  method,
  args
})

describe('pluginApi 权限网关（M-07）', () => {
  it('read:library 放行三个只读方法，其余方法仍拒绝', () => {
    expect(validatePluginApiRequest(req('library.tags'), ['read:library'])).toMatchObject({
      ok: true,
      method: 'library.tags'
    })
    expect(validatePluginApiRequest(req('library.folders'), ['read:library']).ok).toBe(true)
    expect(validatePluginApiRequest(req('library.stats'), ['read:library']).ok).toBe(true)
    expect(
      validatePluginApiRequest(req('selection.addTags', { tags: ['a'] }), ['read:library'])
    ).toMatchObject({ ok: false, error: '缺少权限：write:tags' })
  })

  it('write:tags 只放行标签写入，且参数必须是非空字符串数组', () => {
    expect(
      validatePluginApiRequest(req('selection.addTags', { tags: [' 猫 ', '猫', '动物'] }), [
        'write:tags'
      ])
    ).toEqual({ ok: true, id: 1, method: 'selection.addTags', tags: ['猫', '动物'] })
    expect(
      validatePluginApiRequest(req('selection.removeTags', { tags: [] }), ['write:tags']).ok
    ).toBe(false)
    expect(
      validatePluginApiRequest(req('selection.addTags', { tags: ['a', 2] }), ['write:tags']).ok
    ).toBe(false)
  })

  it('未知方法与无权限一律拒绝，错误信息带所需权限', () => {
    expect(
      validatePluginApiRequest(req('fs.read', { path: '/etc/passwd' }), ['read:library'])
    ).toMatchObject({ ok: false, error: '未知 API：fs.read' })
    expect(validatePluginApiRequest(req('library.tags'), []).ok).toBe(false)
  })

  it('标签数量/长度有上限', () => {
    const many = Array.from({ length: 51 }, (_, i) => `t${i}`)
    expect(normalizeTagArgs({ tags: many }).ok).toBe(false)
    expect(normalizeTagArgs({ tags: ['x'.repeat(81)] }).ok).toBe(false)
  })

  it('只有 network 权限才把 connect-src 放宽到 https:', () => {
    expect(pluginConnectSrc([])).toBe("'none'")
    expect(pluginConnectSrc(['read:library'])).toBe("'none'")
    expect(pluginConnectSrc(['network'])).toBe('https:')
  })
})
