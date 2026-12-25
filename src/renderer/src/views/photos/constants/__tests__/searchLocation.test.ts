// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { searchLocation, setSearchLocation } from '../searchLocation'

describe('searchLocation (D-08)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setSearchLocation('library')
  })

  it('默认全库，切换后写入 localStorage', () => {
    expect(searchLocation.value).toBe('library')
    setSearchLocation('current')
    expect(searchLocation.value).toBe('current')
    expect(window.localStorage.getItem('leaf.search-location')).toBe('current')
  })

  it('损坏/未知值回落全库', async () => {
    window.localStorage.setItem('leaf.search-location', '???')
    vi.resetModules()
    const mod = await import('../searchLocation')
    expect(mod.searchLocation.value).toBe('library')
  })
})
