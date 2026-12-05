import { describe, it, expect } from 'vitest'
import {
  isPresenterCommand,
  presenterProgressText,
  sanitizePresenterState
} from '../presenter'

describe('F-14 演示者视图契约', () => {
  it('命令白名单只认四个', () => {
    for (const c of ['prev', 'next', 'toggle', 'close']) expect(isPresenterCommand(c)).toBe(true)
    for (const c of ['delete', 'exec', '', null, 1]) expect(isPresenterCommand(c)).toBe(false)
  })

  it('索引/总数/间隔越界会被钳制', () => {
    const s = sanitizePresenterState({
      photoId: 'p1',
      title: 'x',
      index: 99,
      total: 10,
      imageUrl: 'thumb://2048/p1',
      intervalMs: 10
    })
    expect(s.index).toBe(9)
    expect(s.intervalMs).toBe(1000)
    expect(sanitizePresenterState({ total: 0, index: 5 }).index).toBe(0)
  })

  it('长标题截断、未知字段不泄漏', () => {
    const s = sanitizePresenterState({ title: 'a'.repeat(1000), evil: 'x' })
    expect(s.title).toHaveLength(300)
    expect('evil' in s).toBe(false)
  })

  it('进度文案从 1 开始计数', () => {
    expect(presenterProgressText({ index: 0, total: 12 })).toBe('1 / 12')
    expect(presenterProgressText({ index: 11, total: 12 })).toBe('12 / 12')
    expect(presenterProgressText({ index: 0, total: 0 })).toBe('0 / 0')
  })
})
