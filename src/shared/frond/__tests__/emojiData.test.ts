import { describe, expect, it } from 'vitest'
import { EMOJI_LIST } from '../emojiData'

describe('emojiData', () => {
  it('contains unique emoji characters and non-empty keywords', () => {
    const seen = new Set<string>()
    for (const e of EMOJI_LIST) {
      expect(e.char.length).toBeGreaterThan(0)
      expect(e.keywords.length).toBeGreaterThan(0)
      seen.add(e.char)
    }
    expect(seen.size).toBe(EMOJI_LIST.length)
    expect(EMOJI_LIST.length).toBeGreaterThanOrEqual(150)
  })
})
