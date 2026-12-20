/**
 * Leaf × Frond · 番茄钟主进程运行态快照（纯类型与纯函数，可单测）
 *
 * 渲染层 PomodoroPage 仍是计时权威；主进程只维护「最近一次同步的快照」，
 * 在 running 时按 deadlineAt 自行递减，供托盘、迷你悬浮窗与护盾消费。
 */

export type PomodoroRuntimeMode = 'work' | 'shortBreak' | 'longBreak'
export type PomodoroRuntimeStatus = 'idle' | 'running' | 'paused'
export type PomodoroRuntimeCommand = 'toggle' | 'skip' | 'reset'

export interface PomodoroRuntimeSnapshot {
  mode: PomodoroRuntimeMode
  status: PomodoroRuntimeStatus
  timeLeftMs: number
  totalMs: number
  taskTitle: string
  projectName: string
  todayCompleted: number
  strictMode: boolean
  updatedAt: number
}

export const POMODORO_MODE_LABEL: Record<PomodoroRuntimeMode, string> = {
  work: '专注',
  shortBreak: '短休息',
  longBreak: '长休息'
}

const MODE_ICON: Record<PomodoroRuntimeMode, string> = {
  work: '🍅',
  shortBreak: '☕',
  longBreak: '🌿'
}

export function createDefaultPomodoroSnapshot(
  overrides: Partial<PomodoroRuntimeSnapshot> = {}
): PomodoroRuntimeSnapshot {
  return {
    mode: 'work',
    status: 'idle',
    timeLeftMs: 25 * 60_000,
    totalMs: 25 * 60_000,
    taskTitle: '',
    projectName: '',
    todayCompleted: 0,
    strictMode: false,
    updatedAt: Date.now(),
    ...overrides
  }
}

export function normalizeRuntimeMode(value: unknown): PomodoroRuntimeMode {
  return value === 'shortBreak' || value === 'longBreak' ? value : 'work'
}

export function normalizeRuntimeStatus(value: unknown): PomodoroRuntimeStatus {
  return value === 'running' || value === 'paused' ? value : 'idle'
}

function clampMs(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(max, Math.max(min, Math.round(value)))
}

function cleanText(value: unknown, max = 120): string | null {
  if (typeof value !== 'string') return null
  return value.trim().slice(0, max)
}

/** 合并渲染层同步的补丁（白名单字段 + 数值夹紧） */
export function mergeRuntimePatch(
  base: PomodoroRuntimeSnapshot,
  raw: unknown
): PomodoroRuntimeSnapshot {
  const patch = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const mode = patch.mode !== undefined ? normalizeRuntimeMode(patch.mode) : base.mode
  const status = patch.status !== undefined ? normalizeRuntimeStatus(patch.status) : base.status
  const totalMs = clampMs(patch.totalMs, 1000, 24 * 60 * 60_000) ?? base.totalMs
  const timeLeftMs = clampMs(patch.timeLeftMs, 0, 24 * 60 * 60_000) ?? base.timeLeftMs
  const taskTitle = cleanText(patch.taskTitle) ?? base.taskTitle
  const projectName = cleanText(patch.projectName) ?? base.projectName
  const todayCompletedRaw = clampMs(patch.todayCompleted, 0, 10_000)
  const todayCompleted = todayCompletedRaw ?? base.todayCompleted
  const strictMode = typeof patch.strictMode === 'boolean' ? patch.strictMode : base.strictMode
  return {
    mode,
    status,
    timeLeftMs,
    totalMs,
    taskTitle,
    projectName,
    todayCompleted,
    strictMode,
    updatedAt: Date.now()
  }
}

/** 倒计时展示：向上取整，保证刚开始时显示满额 25:00 */
export function formatPomodoroClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil((Number.isFinite(ms) ? ms : 0) / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function describeTraySnapshot(snapshot: PomodoroRuntimeSnapshot): {
  tooltip: string
  primary: string
  secondary: string
  menuKey: string
} {
  const clock = formatPomodoroClock(snapshot.timeLeftMs)
  const icon = MODE_ICON[snapshot.mode]
  const label = POMODORO_MODE_LABEL[snapshot.mode]
  const paused = snapshot.status === 'paused' ? '（已暂停）' : ''
  const context = [snapshot.projectName, snapshot.taskTitle].filter(Boolean).join(' · ')
  const primary =
    snapshot.status === 'idle'
      ? `🍅 番茄钟 · 空闲`
      : `${icon} ${label}${paused}${context ? ` · ${context}` : ''}`
  const secondary =
    snapshot.status === 'idle'
      ? `今日完成 ${snapshot.todayCompleted} 个番茄`
      : `剩余 ${clock} · 今日完成 ${snapshot.todayCompleted} 个番茄`
  const tooltip =
    snapshot.status === 'idle'
      ? `Leaf 素材库 · 番茄钟空闲`
      : `Leaf 素材库 · ${icon} ${label}${paused} ${clock}`
  const menuKey = [
    snapshot.mode,
    snapshot.status,
    snapshot.taskTitle,
    snapshot.projectName,
    snapshot.todayCompleted,
    snapshot.strictMode
  ].join('|')
  return { tooltip, primary, secondary, menuKey }
}
