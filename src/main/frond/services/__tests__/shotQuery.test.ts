import { describe, expect, it } from 'vitest'
import { parseShotQuery } from '../shotQuery'

const now = new Date(2026, 11, 20, 15, 30, 0)

describe('parseShotQuery', () => {
  it('treats plain tokens as free text', () => {
    expect(parseShotQuery('发票 号码', now)).toEqual({ q: '发票 号码', freeText: '发票 号码' })
  })

  it('parses name:, text: and quoted values', () => {
    const r = parseShotQuery('name:invoice text: total', now)
    expect(r.name).toBe('invoice')
    expect(r.text).toBe('total')
    expect(r.freeText).toBe('')
  })

  it('parses date keywords relative to now', () => {
    const today = parseShotQuery('date:today', now)
    expect(today.since).toBe(new Date(2026, 11, 20, 0, 0, 0).getTime())
    const yesterday = parseShotQuery('date:yesterday', now)
    expect(yesterday.since).toBe(new Date(2026, 11, 19, 0, 0, 0).getTime())
    const week = parseShotQuery('date:"last week"', now)
    expect(week.since).toBe(now.getTime() - 7 * 24 * 3600 * 1000)
    const lastweek = parseShotQuery('date:lastweek', now)
    expect(lastweek.since).toBe(now.getTime() - 7 * 24 * 3600 * 1000)
  })

  it('keeps unknown date values as free text', () => {
    const r = parseShotQuery('date:someday invoice', now)
    expect(r.since).toBeUndefined()
    expect(r.freeText).toBe('date:someday invoice')
  })

  it('supports a date filter combined with free text', () => {
    const r = parseShotQuery('text:发票 date:today 报销', now)
    expect(r.text).toBe('发票')
    expect(r.since).toBe(new Date(2026, 11, 20, 0, 0, 0).getTime())
    expect(r.freeText).toBe('报销')
  })
})
