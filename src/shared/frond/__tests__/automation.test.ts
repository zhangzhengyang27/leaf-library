import { describe, it, expect } from 'vitest'
import { cronError, cronMatches, firesPerDay, parseCron } from '../cron'
import {
  mergeRunHistory,
  planPluginTask,
  sanitizeAction,
  sanitizeTasks,
  tick
} from '../automationRules'
import type { AutomationTask } from '../automation'

describe('cron 解析与匹配', () => {
  it('解析标准 5 字段并给出错误说明', () => {
    expect(parseCron('0 9 * * *')).not.toBeNull()
    expect(parseCron('*/15 9-18 * * 1-5')).not.toBeNull()
    expect(parseCron('0 9 * *')).toBeNull()
    expect(parseCron('61 9 * * *')).toBeNull()
    expect(cronError('0 9 * *')).toContain('需要 5 个字段')
    expect(cronError('61 9 * * *')).toContain('超出范围')
    expect(cronError('0 9 * * *')).toBeNull()
  })

  it('cronMatches：单边限制字段不因另一字段通配而天天命中', () => {
    const monday9 = parseCron('0 9 * * 1')!
    expect(cronMatches(monday9, new Date(2026, 11, 21, 9, 0))).toBe(true) // 周一
    expect(cronMatches(monday9, new Date(2026, 11, 22, 9, 0))).toBe(false) // 周二
    const firstAndMonday = parseCron('0 0 1 * 1')!
    expect(cronMatches(firstAndMonday, new Date(2026, 11, 1, 0, 0))).toBe(true) // 1 号周二
    expect(cronMatches(firstAndMonday, new Date(2026, 11, 7, 0, 0))).toBe(true) // 周一
    expect(cronMatches(firstAndMonday, new Date(2026, 11, 8, 0, 0))).toBe(false)
  })

  it('firesPerDay 统计每日触发次数', () => {
    expect(firesPerDay(parseCron('*/15 * * * *')!, new Date(2026, 11, 21))).toBe(96)
    expect(firesPerDay(parseCron('*/5 * * * *')!, new Date(2026, 11, 21))).toBe(288)
    expect(firesPerDay(parseCron('0 9 * * 1-5')!, new Date(2026, 11, 21))).toBe(1)
  })
})

describe('Automation 清洗与历史合并', () => {
  it('sanitizeAction 收窄各动作并在关键字段缺失/非法时拒绝', () => {
    expect(sanitizeAction({ type: 'openUrl', url: 'javascript:alert(1)' })).toBeNull()
    expect(sanitizeAction({ type: 'openUrl', url: 'https://example.com' })).toEqual({
      type: 'openUrl',
      url: 'https://example.com'
    })
    expect(sanitizeAction({ type: 'copyText', text: '' })).toBeNull()
    expect(sanitizeAction({ type: 'app', path: 'relative/path' })).toBeNull()
    expect(sanitizeAction({ type: 'app', path: 'C:\\Program Files\\App\\a.exe' })).toEqual({
      type: 'app',
      path: 'C:\\Program Files\\App\\a.exe'
    })
    expect(sanitizeAction({ type: 'system', cmdId: 'deploy.sh' })).toEqual({
      type: 'system',
      cmdId: 'deploy.sh'
    })
    expect(sanitizeAction({ type: 'system', cmdId: '../x' })).toBeNull()
    expect(
      sanitizeAction({
        type: 'aiDigest',
        template: 'morning',
        sources: ['focus', 'bad'],
        output: 'note'
      })
    ).toEqual({ type: 'aiDigest', template: 'morning', sources: ['focus'], output: 'note' })
    expect(
      sanitizeAction({ type: 'aiDigest', template: 'morning', sources: [], output: 'note' })
    ).toBeNull()
    expect(sanitizeAction({ type: 'ai', prompt: '  今天安排  ' })).toEqual({
      type: 'ai',
      prompt: '今天安排'
    })
  })

  it('sanitizeTasks 拒绝重复 id、坏 cron、用户自建 plugin 动作并限制插件任务密度', () => {
    const base = {
      id: 'morning',
      label: '今日简报',
      cron: '0 9 * * *',
      action: { type: 'copyText', text: 'hello' }
    }
    const out = sanitizeTasks([
      base,
      { ...base, id: 'morning' },
      { ...base, id: 'badCron', cron: '99 9 * * *' },
      { ...base, id: 'sneaky', action: { type: 'plugin', cmd: 'run' } },
      { ...base, id: 'owned', owner: 'plugin:demo', action: { type: 'copyText', text: 'x' } }
    ])
    expect(out.tasks.map((t) => t.id)).toEqual(['morning', 'owned'])
    expect(out.rejected.map((r) => r.index)).toEqual([1, 2, 3])
    expect(out.tasks[0]!.lastFiredAt).toBeNull()

    const dense = planPluginTask(
      'demo',
      { label: '每5分钟', cron: '*/5 * * * *', cmd: 'tick' },
      [],
      (cmd) => cmd === 'tick'
    )
    expect(dense.ok).toBe(false)
    if (!dense.ok) expect(dense.error).toContain('太密了')

    const viewCmd = planPluginTask('demo', { cron: '0 9 * * *', cmd: 'show' }, [], () => false)
    expect(viewCmd.ok).toBe(false)
    const ok = planPluginTask(
      'demo',
      { cron: '*/15 * * * *', cmd: 'tick' },
      [],
      (c) => c === 'tick'
    )
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.task.owner).toBe('plugin:demo')
      expect(ok.task.action).toEqual({ type: 'plugin', cmd: 'tick' })
    }
  })

  it('mergeRunHistory 仅对 cron 与 action 未变的任务保留触发历史', () => {
    const prev: AutomationTask[] = [
      {
        id: 'a',
        label: 'A',
        cron: '0 9 * * *',
        enabled: true,
        action: { type: 'copyText', text: 'x' },
        lastFiredAt: 123,
        lastOk: true
      }
    ]
    const same = mergeRunHistory([{ ...prev[0]!, label: 'A2' }], prev)
    expect(same[0]!.lastFiredAt).toBe(123)
    expect(same[0]!.lastOk).toBe(true)
    const changed = mergeRunHistory(
      [{ ...prev[0]!, cron: '0 10 * * *', lastFiredAt: null, lastOk: null }],
      prev
    )
    expect(changed[0]!.lastFiredAt).toBeNull()
  })
})

describe('Automation tick 调度', () => {
  it('同分钟只触发一次，并保留旁路写入的最新历史', async () => {
    let tasks: AutomationTask[] = [
      {
        id: 't1',
        label: 'copy',
        cron: '* * * * *',
        enabled: true,
        action: { type: 'copyText', text: 'x' },
        lastFiredAt: null,
        lastOk: null
      },
      {
        id: 'off',
        label: 'off',
        cron: '* * * * *',
        enabled: false,
        action: { type: 'copyText', text: 'y' },
        lastFiredAt: null,
        lastOk: null
      }
    ]
    const ran: string[] = []
    const deps = {
      now: () => new Date(2026, 11, 21, 9, 30, 10),
      tasks: () => tasks,
      save: (next: AutomationTask[]) => {
        tasks = next
      },
      run: async () => {
        ran.push('t1')
        // 模拟 await 期间旁路（runNow）更新了另一条任务
        tasks = tasks.map((t) => (t.id === 'off' ? { ...t, lastOk: true } : t))
        return { ok: true }
      }
    }
    expect(await tick(deps)).toEqual(['t1'])
    expect(ran).toEqual(['t1'])
    expect(tasks.find((t) => t.id === 't1')!.lastOk).toBe(true)
    expect(tasks.find((t) => t.id === 'off')!.lastOk).toBe(true)
    // 同一分钟再跑不重复触发
    expect(await tick(deps)).toEqual([])
    expect(ran).toHaveLength(1)
  })
})
