/**
 * 番茄钟线格式类型（N6）。
 *
 * DTO 同时用于 SQLite 映射与 IPC 返回；主进程仓库 import 后原路 re-export。
 */

export interface PomodoroTask {
  id: string
  title: string
  description?: string | undefined
  completed: boolean
  priority: number
  /** 预估时长（毫秒）；UI 可换算成番茄数 */
  estimateMs: number | null
  projectId: string | null
  createdAt: number
  completedAt?: number
}

export interface PomodoroRecord {
  id: string
  taskId?: string | undefined
  taskTitle?: string | undefined
  projectId?: string | undefined
  type: 'work' | 'shortBreak' | 'longBreak'
  duration: number
  completedAt: number
  /** B60-25a：真实开始时刻（缺省退化为 completedAt，兼容旧调用方） */
  startedAt?: number | undefined
  date: string // YYYY-MM-DD
}

export interface PomodoroSettings {
  workDuration: number
  shortBreakDuration: number
  longBreakDuration: number
  longBreakInterval: number
  soundEnabled: boolean
  notificationEnabled: boolean
  autoStartBreak: boolean
  autoStartWork: boolean
}

export interface PomodoroPeriodStats {
  total: number
  work: number
  shortBreak: number
  longBreak: number
}

/** getStatistics 返回结构 */
export interface PomodoroStatistics {
  today: PomodoroPeriodStats
  week: PomodoroPeriodStats
  month: PomodoroPeriodStats
}

export interface DailyTrendPoint {
  date: string
  workMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  completedPomodoros: number
  completedTasks: number
}

export interface ProjectDistributionPoint {
  projectId: string | null
  projectName: string
  color: string
  workMinutes: number
  completedPomodoros: number
}

export interface HeatmapCell {
  day: number
  hour: number
  date: string
  workMinutes: number
}

export interface TaskCompletionStats {
  total: number
  completed: number
  completionRate: number
  completedPomodoros: number
  avgPomodorosPerTask: number
  avgEstimateDeviationMs: number
  estimateOverCount: number
  estimateUnderCount: number
}

export interface ProjectTimerOverrides {
  workDuration?: number | null
  shortBreakDuration?: number | null
  longBreakDuration?: number | null
  longBreakInterval?: number | null
}

export interface PomodoroProject {
  id: string
  name: string
  color: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface PersistedTimerState {
  mode: 'work' | 'shortBreak' | 'longBreak'
  status: 'idle' | 'paused' // 不存 running
  timeLeft: number
  currentTaskId: string | null
  consecutiveCount: number
  /** 最近一次更新的 epoch ms（用于排序最近活跃） */
  updatedAt: number
  /** Flowtime：本次专注累计秒数（可选，向后兼容） */
  elapsed?: number
}

export type PomodoroAddTaskOptions = {
  description?: string
  priority?: number
  estimateMs?: number | null
  projectId?: string | null
}

export type PomodoroUpdateTaskPayload = Partial<
  Pick<
    PomodoroTask,
    'title' | 'description' | 'completed' | 'completedAt' | 'priority' | 'estimateMs' | 'projectId'
  >
>

export interface PomodoroTaskSummary {
  taskId: string
  pomodoroCount: number
  workMs: number
  firstStartedAt: number | null
  lastCompletedAt: number | null
  estimateMs: number | null
  estimateDeviationMs: number | null
}

/** PomodoroDataStore 的 IPC 面（只列契约用到的方法） */
export interface PomodoroDataStoreApi {
  getTaskSummary(taskId: string): PomodoroTaskSummary | null
  getRecordDetail(id: string): { record: PomodoroRecord; task: PomodoroTask | null } | null
}
