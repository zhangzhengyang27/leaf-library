import { safeHandle } from '../../ipc/utils'
import { pomodoroRepository } from '../db/repos/PomodoroRepository'
import { projectRepository } from '../db/repos/ProjectRepository'
import { projectSettingsRepository } from '../db/repos/ProjectSettingsRepository'
import { pomodoroTimerStateRepository } from '../db/repos/PomodoroTimerStateRepository'
import type {
  PersistedTimerState,
  PomodoroRecord,
  PomodoroSettings,
  PomodoroUpdateTaskPayload,
  ProjectTimerOverrides
} from '@shared/frond/wire/pomodoro'
import { broadcastFrond, FROND_EVENTS } from './broadcast'
import {
  asRecord,
  optBool,
  optNullableId,
  optNumber,
  optString,
  optionalRecord,
  reqPositiveInt,
  reqString
} from './sanitize'
import { findMainAppWindow, hideLauncher } from '../windows/LauncherWindowManager'
import {
  hideMiniTimerWindow,
  isMiniTimerVisible,
  showMiniTimerWindow,
  toggleMiniTimerWindow
} from '../windows/MiniTimerWindowManager'
import { getShieldInfo } from '../windows/ShieldWindowManager'
import { pomodoroRuntimeService } from '../services/PomodoroRuntimeService'
import { focusShieldService } from '../services/FocusShieldService'
import type { PomodoroRuntimeCommand } from '@shared/frond/pomodoroRuntime'

function refreshTray(): void {
  void import('../../modules/tray').then(({ refreshTrayMenu }) => refreshTrayMenu())
}

const RUNTIME_COMMANDS = new Set<PomodoroRuntimeCommand>(['toggle', 'skip', 'reset'])
const pendingRuntimeCommands: PomodoroRuntimeCommand[] = []
let pomodoroRendererReady = false

function focusMainOnPomodoro(): boolean {
  const target = findMainAppWindow()
  if (!target || target.isDestroyed()) return false
  if (target.isMinimized()) target.restore()
  target.show()
  target.focus()
  target.webContents.send('frond:navigate', '/pomodoro')
  hideLauncher()
  return true
}

function dispatchRuntimeCommand(command: PomodoroRuntimeCommand): boolean {
  if (!RUNTIME_COMMANDS.has(command)) return false
  if (!pomodoroRendererReady) {
    pendingRuntimeCommands.push(command)
    if (pendingRuntimeCommands.length > 8) pendingRuntimeCommands.shift()
    const navigated = focusMainOnPomodoro()
    if (!navigated) pendingRuntimeCommands.pop()
    return navigated
  }
  const target = findMainAppWindow()
  if (!target || target.isDestroyed()) {
    pendingRuntimeCommands.push(command)
    return false
  }
  if (target.isMinimized()) target.restore()
  if (!target.isVisible()) target.show()
  target.webContents.send('frond:pomodoro:command', command)
  return true
}

/** 供主进程内部（托盘等）触发番茄钟控制命令；渲染层页面未挂载时自动跳转并排队 */
export function sendPomodoroRuntimeCommand(command: PomodoroRuntimeCommand): boolean {
  return dispatchRuntimeCommand(command)
}

function parseTaskOptions(raw: unknown):
  | {
      description?: string
      priority?: number
      estimateMs?: number | null
      projectId?: string | null
    }
  | undefined {
  const o = optionalRecord(raw)
  if (!o) return undefined
  return {
    description: optString(o.description, 'description', 2000),
    priority: optNumber(o.priority, 'priority'),
    estimateMs: o.estimateMs === null ? null : optNumber(o.estimateMs, 'estimateMs'),
    projectId: optNullableId(o.projectId, 'projectId')
  }
}

function parseTaskUpdates(raw: unknown): PomodoroUpdateTaskPayload {
  const o = asRecord(raw, 'updates')
  const out: PomodoroUpdateTaskPayload = {}
  if (o.title !== undefined) out.title = reqString(o.title, '任务标题', 200)
  if (o.description !== undefined) out.description = optString(o.description, 'description', 2000)
  if (o.completed !== undefined) out.completed = optBool(o.completed, 'completed')
  if (o.completedAt !== undefined) out.completedAt = optNumber(o.completedAt, 'completedAt')
  if (o.priority !== undefined) out.priority = optNumber(o.priority, 'priority')
  if (o.estimateMs !== undefined)
    out.estimateMs = o.estimateMs === null ? null : (optNumber(o.estimateMs, 'estimateMs') ?? null)
  if (o.projectId !== undefined) out.projectId = optNullableId(o.projectId, 'projectId') ?? null
  return out
}

function parseRecord(raw: unknown): Omit<PomodoroRecord, 'id' | 'date'> {
  const o = asRecord(raw, 'record')
  const type = o.type === 'shortBreak' || o.type === 'longBreak' ? o.type : 'work'
  const duration = optNumber(o.duration, 'duration')
  if (duration === undefined || duration <= 0) throw new Error('duration 必须为正数（毫秒）')
  const completedAt = optNumber(o.completedAt, 'completedAt') ?? Date.now()
  return {
    type,
    duration: Math.min(duration, 24 * 60 * 60 * 1000),
    completedAt,
    startedAt: optNumber(o.startedAt, 'startedAt'),
    taskId: optNullableId(o.taskId, 'taskId') ?? undefined,
    taskTitle: optString(o.taskTitle, 'taskTitle', 200),
    projectId: optNullableId(o.projectId, 'projectId') ?? undefined
  }
}

function parseSettings(raw: unknown): Partial<PomodoroSettings> {
  const o = asRecord(raw, 'settings')
  const out: Partial<PomodoroSettings> = {}
  for (const key of [
    'workDuration',
    'shortBreakDuration',
    'longBreakDuration',
    'longBreakInterval'
  ] as const) {
    const v = optNumber(o[key], key)
    if (v !== undefined) out[key] = Math.max(1, Math.min(24 * 60, Math.floor(v)))
  }
  for (const key of [
    'soundEnabled',
    'notificationEnabled',
    'autoStartBreak',
    'autoStartWork'
  ] as const) {
    const v = optBool(o[key], key)
    if (v !== undefined) out[key] = v
  }
  return out
}

export function registerPomodoroIpcHandlers(): void {
  // ── 任务 ──
  safeHandle('frond:pomodoro:tasks', () => pomodoroRepository.getTasks())

  safeHandle('frond:pomodoro:addTask', (_e, title: unknown, options: unknown) => {
    const created = pomodoroRepository.addTask(
      reqString(title, '任务标题', 200),
      parseTaskOptions(options)
    )
    broadcastFrond(FROND_EVENTS.pomodoro)
    return created
  })

  safeHandle('frond:pomodoro:updateTask', (_e, id: unknown, updates: unknown) => {
    const updated =
      pomodoroRepository.updateTask(reqString(id, 'id', 200), parseTaskUpdates(updates)) ?? null
    if (updated) broadcastFrond(FROND_EVENTS.pomodoro)
    return updated
  })

  safeHandle('frond:pomodoro:completeTask', (_e, id: unknown) => {
    const updated = pomodoroRepository.completeTask(reqString(id, 'id', 200))
    if (updated) broadcastFrond(FROND_EVENTS.pomodoro)
    return updated
  })

  safeHandle('frond:pomodoro:deleteTask', (_e, id: unknown) => {
    const ok = pomodoroRepository.deleteTask(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.pomodoro)
    return ok
  })

  safeHandle('frond:pomodoro:taskSummary', (_e, id: unknown) =>
    pomodoroRepository.getTaskSummary(reqString(id, 'id', 200))
  )

  // ── 记录 ──
  safeHandle('frond:pomodoro:records', () => pomodoroRepository.getRecords())

  safeHandle('frond:pomodoro:todayRecords', () => pomodoroRepository.getTodayRecords())

  safeHandle('frond:pomodoro:addRecord', (_e, raw: unknown) => {
    const created = pomodoroRepository.addRecord(parseRecord(raw))
    broadcastFrond(FROND_EVENTS.pomodoro)
    return created
  })

  safeHandle('frond:pomodoro:recordDetail', (_e, id: unknown) =>
    pomodoroRepository.getRecordDetail(reqString(id, 'id', 200))
  )

  safeHandle('frond:pomodoro:updateRecordNote', (_e, id: unknown, note: unknown) => {
    const updated = pomodoroRepository.updateRecordNote(
      reqString(id, 'id', 200),
      optString(note, 'note', 5000) ?? ''
    )
    if (updated) broadcastFrond(FROND_EVENTS.pomodoro)
    return updated
  })

  // ── 统计与设置 ──
  safeHandle('frond:pomodoro:statistics', () => pomodoroRepository.getStatistics())

  safeHandle('frond:pomodoro:dailyTrend', (_e, days: unknown) =>
    pomodoroRepository.getDailyTrend(reqPositiveInt(days, 'days', 7, 180))
  )

  safeHandle('frond:pomodoro:focusHeatmap', (_e, days: unknown) =>
    pomodoroRepository.getFocusHeatmap(reqPositiveInt(days, 'days', 28, 60))
  )

  safeHandle('frond:pomodoro:projectDistribution', (_e, from: unknown, to: unknown) => {
    const end = optNumber(to, 'to') ?? Date.now()
    const start = optNumber(from, 'from') ?? end - 7 * 24 * 60 * 60 * 1000
    return pomodoroRepository.getProjectDistribution(start, end)
  })

  safeHandle('frond:pomodoro:taskCompletionStats', (_e, from: unknown, to: unknown) => {
    const end = optNumber(to, 'to') ?? Date.now()
    const start = optNumber(from, 'from') ?? end - 30 * 24 * 60 * 60 * 1000
    return pomodoroRepository.getTaskCompletionStats(start, end)
  })

  safeHandle('frond:pomodoro:settings', () => pomodoroRepository.getSettings())

  safeHandle('frond:pomodoro:saveSettings', (_e, raw: unknown) => {
    pomodoroRepository.saveSettings(parseSettings(raw))
    broadcastFrond(FROND_EVENTS.pomodoro)
    return pomodoroRepository.getSettings()
  })

  // ── 项目 ──
  safeHandle('frond:pomodoro:projects', () => projectRepository.getAll())

  safeHandle('frond:pomodoro:addProject', (_e, name: unknown, color: unknown) => {
    const created = projectRepository.add(
      reqString(name, '项目名称', 80),
      optString(color, 'color', 20) ?? '#3297ff'
    )
    broadcastFrond(FROND_EVENTS.pomodoro)
    return created
  })

  safeHandle('frond:pomodoro:deleteProject', (_e, id: unknown) => {
    const ok = projectRepository.softDelete(reqString(id, 'id', 200))
    if (ok) broadcastFrond(FROND_EVENTS.pomodoro)
    return ok
  })

  safeHandle('frond:pomodoro:projectSettings', (_e, projectId: unknown) =>
    projectSettingsRepository.get(reqString(projectId, 'projectId', 200))
  )

  safeHandle('frond:pomodoro:saveProjectSettings', (_e, projectId: unknown, raw: unknown) => {
    const o = asRecord(raw, 'overrides')
    const overrides: ProjectTimerOverrides = {}
    for (const key of [
      'workDuration',
      'shortBreakDuration',
      'longBreakDuration',
      'longBreakInterval'
    ] as const) {
      if (o[key] === null) overrides[key] = null
      else {
        const v = optNumber(o[key], key)
        if (v !== undefined) overrides[key] = Math.max(1, Math.min(24 * 60, Math.floor(v)))
      }
    }
    const saved = projectSettingsRepository.save(reqString(projectId, 'projectId', 200), overrides)
    broadcastFrond(FROND_EVENTS.pomodoro)
    return saved
  })

  // ── 计时器持久状态 ──
  safeHandle('frond:pomodoro:timerStates', () => pomodoroTimerStateRepository.getAll())

  safeHandle('frond:pomodoro:saveTimerState', (_e, projectId: unknown, raw: unknown) => {
    const o = asRecord(raw, 'timerState')
    const mode = o.mode === 'shortBreak' || o.mode === 'longBreak' ? o.mode : ('work' as const)
    const id = reqString(projectId, 'projectId', 200)
    const state: PersistedTimerState = {
      mode,
      status: o.status === 'paused' ? 'paused' : 'idle',
      timeLeft: Math.max(0, Math.floor(optNumber(o.timeLeft, 'timeLeft') ?? 0)),
      currentTaskId: optNullableId(o.currentTaskId, 'currentTaskId') ?? null,
      consecutiveCount: Math.max(
        0,
        Math.floor(optNumber(o.consecutiveCount, 'consecutiveCount') ?? 0)
      ),
      updatedAt: optNumber(o.updatedAt, 'updatedAt') ?? Date.now(),
      elapsed: Math.max(0, Math.floor(optNumber(o.elapsed, 'elapsed') ?? 0))
    }
    pomodoroTimerStateRepository.save(id, state)
    broadcastFrond(FROND_EVENTS.pomodoro)
    return state
  })

  safeHandle('frond:pomodoro:deleteTimerState', (_e, projectId: unknown) => {
    const ok = pomodoroTimerStateRepository.delete(reqString(projectId, 'projectId', 200))
    if (ok) broadcastFrond(FROND_EVENTS.pomodoro)
    return ok
  })

  // ── 主进程运行态（托盘 / 迷你悬浮窗 / 护盾消费） ──
  safeHandle('frond:pomodoro:runtimeSnapshot', () => pomodoroRuntimeService.getSnapshot())

  safeHandle('frond:pomodoro:syncRuntime', (_e, patch: unknown) =>
    pomodoroRuntimeService.syncFromRenderer(patch)
  )

  safeHandle('frond:pomodoro:runtimeReady', () => {
    pomodoroRendererReady = true
    return pendingRuntimeCommands.splice(0)
  })

  safeHandle('frond:pomodoro:runtimeUnready', () => {
    pomodoroRendererReady = false
    return true
  })

  safeHandle('frond:pomodoro:runtimeCommand', (_e, rawCommand: unknown) => {
    const command = reqString(rawCommand, 'command', 20) as PomodoroRuntimeCommand
    if (!RUNTIME_COMMANDS.has(command)) throw new Error('无效的番茄钟命令')
    return dispatchRuntimeCommand(command)
  })

  safeHandle('frond:pomodoro:focusMain', () => focusMainOnPomodoro())

  safeHandle('frond:pomodoro:miniShow', () => {
    const ok = showMiniTimerWindow()
    refreshTray()
    return ok
  })
  safeHandle('frond:pomodoro:miniHide', () => {
    const ok = hideMiniTimerWindow()
    refreshTray()
    return ok
  })
  safeHandle('frond:pomodoro:miniToggle', () => {
    const visible = toggleMiniTimerWindow()
    refreshTray()
    return visible
  })
  safeHandle('frond:pomodoro:miniIsVisible', () => isMiniTimerVisible())

  // ── 专注护盾完整策略 ──
  safeHandle('frond:shield:getConfig', () => focusShieldService.getConfig())
  safeHandle('frond:shield:setConfig', (_e, patch: unknown) => {
    const config = focusShieldService.setConfig(patch)
    refreshTray()
    return config
  })
  safeHandle('frond:shield:temporaryAllow', () => {
    focusShieldService.temporaryAllow()
    return true
  })
  safeHandle('frond:shield:currentInfo', () => getShieldInfo())
}
