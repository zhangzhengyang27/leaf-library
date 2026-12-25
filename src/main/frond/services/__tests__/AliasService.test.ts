import { describe, expect, it } from 'vitest'
import { AliasService } from '../AliasService'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 测试夹具类型由实现推导
function createStore(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get: (key: string) => map.get(key) ?? null,
    set: (key: string, value: string) => {
      map.set(key, value)
    },
    dump: () => Object.fromEntries(map.entries())
  }
}

describe('AliasService', () => {
  it('adds, normalizes, and removes aliases', () => {
    const store = createStore()
    const service = new AliasService(store)
    expect(service.set('cmd:snippets', '  SN ')).toBe(true)
    expect(service.getForCommand('cmd:snippets')).toEqual(['sn'])
    expect(service.getForCommand('cmd:missing')).toEqual([])
    expect(service.remove('cmd:snippets', 'sn')).toBe(true)
    expect(service.getAll()).toEqual({})
  })

  it('rejects invalid, duplicate, and over-limit aliases', () => {
    const service = new AliasService(createStore())
    expect(service.set('', 'x')).toBe(false)
    expect(service.set('cmd:snippets', '   ')).toBe(false)
    expect(service.set('cmd:snippets', 'a'.repeat(41))).toBe(false)
    expect(service.set('cmd:snippets', 'sn')).toBe(true)
    expect(service.set('cmd:snippets', 'SN')).toBe(false)
    for (let i = 0; i < 7; i++) expect(service.set('cmd:snippets', `a${i}`)).toBe(true)
    expect(service.getForCommand('cmd:snippets')).toHaveLength(8)
    expect(service.set('cmd:snippets', 'overflow')).toBe(false)
  })

  it('returns false when removing an unknown command or alias', () => {
    const service = new AliasService(createStore())
    expect(service.remove('cmd:snippets', 'sn')).toBe(false)
    service.set('cmd:snippets', 'sn')
    expect(service.remove('cmd:snippets', 'nope')).toBe(false)
  })

  it('handles malformed or legacy-shaped stored aliases safely', () => {
    const broken = new AliasService(createStore({ aliases: '{not-json' }))
    expect(broken.getAll()).toEqual({})
    const shaped = new AliasService(
      createStore({ aliases: JSON.stringify({ 'cmd:notes': ['N', 1, '', 'N'], bad: 'x' }) })
    )
    expect(shaped.getAll()).toEqual({ 'cmd:notes': ['n'] })
  })
})
