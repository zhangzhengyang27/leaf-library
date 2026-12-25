/**
 * Leaf × Frond · 番茄钟主进程运行态服务
 *
 * 渲染层 PomodoroPage 是计时权威；每次状态变化（开始/暂停/重置/跳过/切模式/切任务）
 * 把快照同步到主进程。主进程在 running 时按 deadlineAt 自行递减，避免主窗口
 * 隐藏后 Chromium 定时器节流导致托盘 / 迷你悬浮窗倒计时停滞。
 *
 * 消费者：托盘状态与快捷操作、迷你悬浮窗、专注护盾（工作计时进行中才激活）。
 */
import { pomodoroRepository } from '../db/repos/PomodoroRepository'
import { pomodoroTimerStateRepository } from '../db/repos/PomodoroTimerStateRepository'
import {
  createDefaultPomodoroSnapshot,
  mergeRuntimePatch,
  type PomodoroRuntimeMode,
  type PomodoroRuntimeSnapshot
} from '@shared/frond/pomodoroRuntime'
import type { PomodoroSettings } from '@shared/frond/wire/pomodoro'
import { pushMiniTimerSnapshot } from '../windows/MiniTimerWindowManager'

const TIMER_PROJECT_KEY = 'global'

function durationForMode(mode: PomodoroRuntimeMode, settings: PomodoroSettings): number {
  const mins =
    mode === 'work'
      ? settings.workDuration
      : mode === 'shortBreak'
        ? settings.shortBreakDuration
        : settings.longBreakDuration
  return Math.max(1, Math.floor(mins)) * 60_000
}

class PomodoroRuntimeService {
  private snapshot: PomodoroRuntimeSnapshot = createDefaultPomodoroSnapshot()
  private deadlineAt: number | null = null
  private clock: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<(snapshot: PomodoroRuntimeSnapshot) => void>()
  private initialized = false

  /** 应用启动时调用一次：从持久化状态恢复（只恢复 idle/paused），启动时钟 */
  init(): void {
    if (this.initialized) return
    this.initialized = true
    this.hydrate()
    this.clock = setInterval(() => this.tick(), 1000)
  }

  private hydrate(): void {
    try {
      const settings = pomodoroRepository.getSettings()
      const saved = pomodoroTimerStateRepository.get(TIMER_PROJECT_KEY)
      let todayCompleted = 0
      try {
        todayCompleted = pomodoroRepository.getStatistics().today.work
      } catch {
        /* 统计失败不影响运行态恢复 */
      }
      if (!saved) {
        this.snapshot = createDefaultPomodoroSnapshot({
          timeLeftMs: durationForMode('work', settings),
          totalMs: durationForMode('work', settings),
          todayCompleted
        })
        return
      }
      const totalMs = durationForMode(saved.mode, settings)
      const timeLeftMs = saved.timeLeft > 0 ? Math.min(saved.timeLeft, totalMs) : totalMs
      const paused = saved.status === 'paused' && saved.timeLeft > 0
      this.snapshot = createDefaultPomodoroSnapshot({
        mode: saved.mode,
        status: paused ? 'paused' : 'idle',
        timeLeftMs: paused ? timeLeftMs : totalMs,
        totalMs,
        todayCompleted
      })
    } catch {
      this.snapshot = createDefaultPomodoroSnapshot()
    }
  }

  getSnapshot(): PomodoroRuntimeSnapshot {
    return { ...this.snapshot }
  }

  onChange(listener: (snapshot: PomodoroRuntimeSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 渲染层同步快照补丁；同时重锚 deadline，供主进程独立倒计时 */
  syncFromRenderer(raw: unknown): PomodoroRuntimeSnapshot {
    const previous = this.snapshot
    const next = mergeRuntimePatch(previous, raw)
    // timeLeftMs 未提供时沿用主进程当前推算值，避免 running 中被旧值覆盖
    const patch = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    if (patch.timeLeftMs === undefined && previous.status === 'running') {
      next.timeLeftMs = this.currentTimeLeft()
    }
    this.snapshot = next
    if (next.status === 'running') {
      this.deadlineAt = Date.now() + Math.max(0, next.timeLeftMs)
    } else {
      this.deadlineAt = null
    }
    this.emit()
    return this.getSnapshot()
  }

  private currentTimeLeft(): number {
    if (this.snapshot.status !== 'running' || this.deadlineAt === null) {
      return this.snapshot.timeLeftMs
    }
    return Math.max(0, this.deadlineAt - Date.now())
  }

  private tick(): void {
    if (this.snapshot.status !== 'running' || this.deadlineAt === null) return
    const left = Math.max(0, this.deadlineAt - Date.now())
    if (left <= 0) {
      // 渲染层会在自己的 tick 里落记录/切换阶段并再次同步；这里先给出 00:00 空闲态，
      // 避免主窗口隐藏被节流时托盘/迷你窗停在 00:01。
      this.deadlineAt = null
      this.snapshot = {
        ...this.snapshot,
        status: 'idle',
        timeLeftMs: 0,
        updatedAt: Date.now()
      }
      this.emit()
      return
    }
    if (Math.abs(left - this.snapshot.timeLeftMs) < 250) return
    this.snapshot = { ...this.snapshot, timeLeftMs: left, updatedAt: Date.now() }
    this.emit()
  }

  private emit(): void {
    const snapshot = this.getSnapshot()
    pushMiniTimerSnapshot(snapshot)
    for (const listener of this.listeners) {
      try {
        listener(snapshot)
      } catch {
        /* 单个订阅者异常不影响其它消费者 */
      }
    }
  }

  dispose(): void {
    if (this.clock) {
      clearInterval(this.clock)
      this.clock = null
    }
    this.listeners.clear()
    this.initialized = false
  }
}

export const pomodoroRuntimeService = new PomodoroRuntimeService()
