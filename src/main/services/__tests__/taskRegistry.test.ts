import { describe, it, expect, vi, afterEach } from 'vitest'
import { TaskRegistry } from '../TaskRegistry'

afterEach(() => {
  vi.useRealTimers()
})

describe('G-08 统一任务注册表', () => {
  it('进度、速度、剩余时间与完成态', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const r = new TaskRegistry()
    const t = r.start({ kind: 'import', title: '导入 100 项', total: 100 })
    vi.setSystemTime(3_000)
    r.update(t.id, { current: 40 })
    const mid = r.get(t.id)!
    expect(mid.current).toBe(40)
    expect(mid.speedPerSec).toBeCloseTo(20)
    expect(mid.etaSec).toBe(3)
    r.finish(t.id)
    expect(r.get(t.id)?.status).toBe('done')
    expect(r.get(t.id)?.current).toBe(100)
  })

  it('失败项去重并保留最近 20 条', () => {
    const r = new TaskRegistry()
    const t = r.start({ kind: 'import', title: 'x', total: 30 })
    r.update(t.id, { failedItem: 'a.png' })
    r.update(t.id, { failedItem: 'a.png' })
    for (let i = 0; i < 25; i++) r.update(t.id, { failedItem: `f${i}.png` })
    expect(r.get(t.id)?.failedItems).toHaveLength(20)
    expect(r.get(t.id)?.failedItems.at(-1)).toBe('f24.png')
  })

  it('取消只对 cancellable 生效，并调用取消回调', () => {
    const r = new TaskRegistry()
    const t = r.start({ kind: 'merge', title: '合并', cancellable: true })
    let called = 0
    r.setCancelHandler(t.id, () => called++)
    expect(r.cancel(t.id)).toBe(true)
    expect(called).toBe(1)
    expect(r.get(t.id)?.status).toBe('cancelled')

    const fixed = r.start({ kind: 'backup', title: '备份', cancellable: false })
    expect(r.cancel(fixed.id)).toBe(false)
  })

  it('暂停/继续走 pauseHandler；暂停时长不计入速度', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const r = new TaskRegistry()
    const t = r.start({ kind: 'index', title: '索引', total: 100, pausable: true })
    const states: boolean[] = []
    r.setPauseHandler(t.id, (p) => states.push(p))
    vi.setSystemTime(2_000)
    r.update(t.id, { current: 10 })
    expect(r.get(t.id)?.speedPerSec).toBeCloseTo(10)
    vi.setSystemTime(3_000)
    expect(r.setPaused(t.id, true)).toBe(true)
    expect(r.get(t.id)?.status).toBe('paused')
    vi.setSystemTime(13_000)
    expect(r.setPaused(t.id, false)).toBe(true)
    vi.setSystemTime(14_000)
    r.update(t.id, { current: 20 })
    const resumed = r.get(t.id)!
    expect(states).toEqual([true, false])
    expect(resumed.speedPerSec).toBeCloseTo(10)
    expect(resumed.etaSec).toBe(8)

    const fixed = r.start({ kind: 'import', title: '导入' })
    expect(r.setPaused(fixed.id, true)).toBe(false)
  })

  it('失败/取消态不被 finish 覆盖，列表按活跃优先排序', () => {
    const r = new TaskRegistry()
    const a = r.start({ kind: 'backup', title: '备份A' })
    const b = r.start({ kind: 'merge', title: '合并B' })
    r.fail(a.id, '磁盘满')
    r.finish(a.id)
    expect(r.get(a.id)?.status).toBe('failed')
    r.finish(b.id)
    const list = r.list()
    expect(list[0].status).toBe('failed')
    expect(list.at(-1)?.status).toBe('done')
  })

  it('列表触发 prune，只保留最近 50 条终态任务', () => {
    const r = new TaskRegistry()
    for (let i = 0; i < 60; i++) {
      const t = r.start({ kind: 'export', title: `任务${i}` })
      r.finish(t.id)
    }
    expect(r.list()).toHaveLength(50)
  })
})
