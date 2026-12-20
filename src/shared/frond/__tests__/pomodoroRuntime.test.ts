import { describe, it, expect } from 'vitest'
import {
  createDefaultPomodoroSnapshot,
  describeTraySnapshot,
  formatPomodoroClock,
  mergeRuntimePatch,
  normalizeRuntimeMode,
  normalizeRuntimeStatus
} from '../pomodoroRuntime'

describe('pomodoroRuntime 纯逻辑', () => {
  it('formatPomodoroClock 向上取整并补零', () => {
    expect(formatPomodoroClock(25 * 60_000)).toBe('25:00')
    expect(formatPomodoroClock(61_000)).toBe('01:01')
    expect(formatPomodoroClock(999)).toBe('00:01')
    expect(formatPomodoroClock(0)).toBe('00:00')
    expect(formatPomodoroClock(-500)).toBe('00:00')
  })

  it('normalize mode/status 对非法值回退默认', () => {
    expect(normalizeRuntimeMode('shortBreak')).toBe('shortBreak')
    expect(normalizeRuntimeMode('longBreak')).toBe('longBreak')
    expect(normalizeRuntimeMode('x')).toBe('work')
    expect(normalizeRuntimeStatus('running')).toBe('running')
    expect(normalizeRuntimeStatus('paused')).toBe('paused')
    expect(normalizeRuntimeStatus(null)).toBe('idle')
  })

  it('mergeRuntimePatch 白名单字段并夹紧数值', () => {
    const base = createDefaultPomodoroSnapshot()
    const next = mergeRuntimePatch(base, {
      mode: 'shortBreak',
      status: 'running',
      timeLeftMs: 123_456.7,
      totalMs: 300_000,
      taskTitle: '  写计划  ',
      projectName: 'Leaf',
      todayCompleted: 3.9,
      strictMode: true,
      extra: 'ignored'
    })
    expect(next.mode).toBe('shortBreak')
    expect(next.status).toBe('running')
    expect(next.timeLeftMs).toBe(123_457)
    expect(next.totalMs).toBe(300_000)
    expect(next.taskTitle).toBe('写计划')
    expect(next.projectName).toBe('Leaf')
    expect(next.todayCompleted).toBe(4)
    expect(next.strictMode).toBe(true)

    const clamped = mergeRuntimePatch(base, { timeLeftMs: -10, totalMs: 0, todayCompleted: -5 })
    expect(clamped.timeLeftMs).toBe(0)
    expect(clamped.totalMs).toBe(1000)
    expect(clamped.todayCompleted).toBe(0)
  })

  it('describeTraySnapshot 区分空闲 / 运行 / 暂停并携带上下文', () => {
    const idle = describeTraySnapshot(createDefaultPomodoroSnapshot({ todayCompleted: 2 }))
    expect(idle.primary).toContain('空闲')
    expect(idle.secondary).toContain('今日完成 2 个番茄')
    expect(idle.tooltip).toContain('番茄钟空闲')

    const running = describeTraySnapshot(
      createDefaultPomodoroSnapshot({
        status: 'running',
        timeLeftMs: 24 * 60_000 + 31_000,
        projectName: 'Leaf',
        taskTitle: '合并 Frond',
        todayCompleted: 2
      })
    )
    expect(running.primary).toBe('🍅 专注 · Leaf · 合并 Frond')
    expect(running.secondary).toBe('剩余 24:31 · 今日完成 2 个番茄')
    expect(running.tooltip).toBe('Leaf 素材库 · 🍅 专注 24:31')

    const paused = describeTraySnapshot(
      createDefaultPomodoroSnapshot({ status: 'paused', mode: 'shortBreak', timeLeftMs: 120_000 })
    )
    expect(paused.primary).toContain('短休息（已暂停）')
    expect(paused.tooltip).toContain('短休息（已暂停） 02:00')
    expect(paused.menuKey).not.toBe(running.menuKey)
  })
})
