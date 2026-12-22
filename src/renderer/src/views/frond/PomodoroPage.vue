<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  NButton,
  NCheckbox,
  NEmpty,
  NInput,
  NInputNumber,
  NModal,
  NProgress,
  NSelect,
  NSlider,
  NTag
} from 'naive-ui'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import type {
  DailyTrendPoint,
  HeatmapCell,
  PersistedTimerState,
  PomodoroProject,
  PomodoroRecord,
  PomodoroSettings,
  PomodoroStatistics,
  PomodoroTask,
  ProjectDistributionPoint
} from '@shared/frond/wire/pomodoro'
import type { PomodoroRuntimeCommand, PomodoroRuntimeSnapshot } from '@shared/frond/pomodoroRuntime'
import { parseShieldListText, type ShieldConfig } from '@shared/frond/focusShield'
import PomodoroStatsPanel from './components/PomodoroStatsPanel.vue'
import { SOUNDSCAPES, useSoundscapes, type SoundscapeId } from './composables/useSoundscapes'

type ShieldConfigView = ShieldConfig & {
  supported: boolean
  websiteBlockSupported: boolean
  enforcementSupported: boolean
}

const toast = useToast()

type Mode = 'work' | 'shortBreak' | 'longBreak'
const TIMER_PROJECT_KEY = 'global'
const MODE_LABEL: Record<Mode, string> = { work: '专注', shortBreak: '短休息', longBreak: '长休息' }

const settings = ref<PomodoroSettings>({
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  longBreakInterval: 4,
  soundEnabled: true,
  notificationEnabled: true,
  autoStartBreak: false,
  autoStartWork: false
})
const tasks = ref<PomodoroTask[]>([])
const records = ref<PomodoroRecord[]>([])
const todayRecords = ref<PomodoroRecord[]>([])
const stats = ref<PomodoroStatistics | null>(null)
const projects = ref<PomodoroProject[]>([])
const heatmapCells = ref<HeatmapCell[]>([])
const dailyTrend = ref<DailyTrendPoint[]>([])
const projectDistribution = ref<ProjectDistributionPoint[]>([])

const {
  current: soundscape,
  volume: soundVolume,
  start: startSoundscape,
  stop: stopSoundscape,
  setVolume: setSoundscapeVolume
} = useSoundscapes()
const soundOptions = SOUNDSCAPES.filter((s) => s.id !== 'none')
const soundscapeLabel = computed(
  () => SOUNDSCAPES.find((s) => s.id === soundscape.value)?.label ?? '无'
)

function toggleSoundscape(id: SoundscapeId): void {
  try {
    if (soundscape.value === id) {
      stopSoundscape()
      return
    }
    startSoundscape(id)
  } catch (error) {
    toast.error('无法播放声景白噪音', { description: (error as Error).message })
  }
}

const mode = ref<Mode>('work')
const status = ref<'idle' | 'running' | 'paused'>('idle')
const timeLeft = ref(settings.value.workDuration * 60_000)
const currentTaskId = ref<string | null>(null)
const currentProjectId = ref<string | null>(null)
const consecutiveCount = ref(0)
const startedAt = ref<number | null>(null)
let timer: ReturnType<typeof setInterval> | undefined
let targetEnd = 0

const totalDuration = computed(() => {
  const mins =
    mode.value === 'work'
      ? settings.value.workDuration
      : mode.value === 'shortBreak'
        ? settings.value.shortBreakDuration
        : settings.value.longBreakDuration
  return Math.max(1, mins) * 60_000
})

const progress = computed(() => {
  if (totalDuration.value <= 0) return 0
  return Math.min(
    100,
    Math.max(0, ((totalDuration.value - timeLeft.value) / totalDuration.value) * 100)
  )
})

const clockText = computed(() => {
  const totalSec = Math.max(0, Math.ceil(timeLeft.value / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
})

const activeTask = computed(() => tasks.value.find((t) => t.id === currentTaskId.value) ?? null)
const activeProject = computed(
  () => projects.value.find((p) => p.id === currentProjectId.value) ?? null
)

const taskOptions = computed(() => [
  { label: '不关联任务', value: '' },
  ...tasks.value.filter((t) => !t.completed).map((t) => ({ label: t.title, value: t.id }))
])
const projectOptions = computed(() => [
  { label: '默认项目', value: '' },
  ...projects.value.map((p) => ({ label: p.name, value: p.id }))
])

const todayWorkCount = computed(() => stats.value?.today.work ?? 0)
const todayWorkMinutes = computed(() =>
  Math.round(
    todayRecords.value.filter((r) => r.type === 'work').reduce((sum, r) => sum + r.duration, 0) /
      60_000
  )
)
const weekWorkCount = computed(() => stats.value?.week.work ?? 0)

async function loadAll(): Promise<void> {
  try {
    const rangeEnd = new Date()
    rangeEnd.setHours(0, 0, 0, 0)
    rangeEnd.setDate(rangeEnd.getDate() + 1)
    const rangeStart = new Date(rangeEnd)
    rangeStart.setDate(rangeStart.getDate() - 7)
    const [s, ts, rs, trs, st, ps, trend, heat, dist] = await Promise.all([
      window.api.frond.pomodoro.settings(),
      window.api.frond.pomodoro.tasks(),
      window.api.frond.pomodoro.records(),
      window.api.frond.pomodoro.todayRecords(),
      window.api.frond.pomodoro.statistics(),
      window.api.frond.pomodoro.projects(),
      window.api.frond.pomodoro.dailyTrend(7).catch(() => [] as DailyTrendPoint[]),
      window.api.frond.pomodoro.focusHeatmap(7).catch(() => [] as HeatmapCell[]),
      window.api.frond.pomodoro
        .projectDistribution(rangeStart.getTime(), rangeEnd.getTime())
        .catch(() => [] as ProjectDistributionPoint[])
    ])
    settings.value = s
    tasks.value = ts
    records.value = rs.slice(0, 30)
    todayRecords.value = trs
    stats.value = st
    projects.value = ps
    dailyTrend.value = trend
    heatmapCells.value = heat
    projectDistribution.value = dist
    if (status.value === 'idle') timeLeft.value = totalDuration.value
  } catch (error) {
    toast.error('番茄钟数据加载失败', { description: (error as Error).message })
  }
}

function persistedState(): PersistedTimerState {
  return {
    mode: mode.value,
    status: status.value === 'running' ? 'paused' : status.value,
    timeLeft: Math.max(0, Math.round(timeLeft.value)),
    currentTaskId: currentTaskId.value,
    consecutiveCount: consecutiveCount.value,
    updatedAt: Date.now()
  }
}

async function persistState(): Promise<void> {
  try {
    await window.api.frond.pomodoro.saveTimerState(TIMER_PROJECT_KEY, persistedState())
  } catch {
    /* 持久化失败不影响当前计时 */
  }
}

function stopTicker(): void {
  if (timer) {
    clearInterval(timer)
    timer = undefined
  }
}

function tick(): void {
  const left = targetEnd - Date.now()
  timeLeft.value = Math.max(0, left)
  if (left <= 0) {
    stopTicker()
    void finishSession()
  }
}

async function startTimer(): Promise<void> {
  if (status.value === 'running') return
  if (status.value === 'idle') {
    timeLeft.value = totalDuration.value
    startedAt.value = Date.now()
  }
  targetEnd = Date.now() + timeLeft.value
  status.value = 'running'
  timer = setInterval(tick, 200)
  void syncRuntime()
  if (settings.value.notificationEnabled) {
    try {
      void window.api.notification.info('番茄钟', `${MODE_LABEL[mode.value]}开始`)
    } catch {
      /* 忽略通知失败 */
    }
  }
}

function pauseTimer(): void {
  if (status.value !== 'running') return
  timeLeft.value = Math.max(0, targetEnd - Date.now())
  status.value = 'paused'
  stopTicker()
  void syncRuntime()
  void persistState()
}

function resetTimer(): void {
  stopTicker()
  status.value = 'idle'
  timeLeft.value = totalDuration.value
  startedAt.value = null
  void syncRuntime()
  void persistState()
}

function switchMode(next: Mode): void {
  stopTicker()
  mode.value = next
  status.value = 'idle'
  timeLeft.value = totalDuration.value
  startedAt.value = null
  void syncRuntime()
  void persistState()
}

async function finishSession(): Promise<void> {
  const finishedMode = mode.value
  const wasRunning = status.value === 'running'
  status.value = 'idle'
  if (!wasRunning) return

  try {
    if (finishedMode === 'work') {
      const task = activeTask.value
      await window.api.frond.pomodoro.addRecord({
        type: 'work',
        duration: totalDuration.value,
        completedAt: Date.now(),
        startedAt: startedAt.value ?? undefined,
        taskId: task?.id ?? undefined,
        taskTitle: task?.title ?? undefined,
        projectId: currentProjectId.value ?? undefined
      })
      consecutiveCount.value += 1
      mode.value =
        consecutiveCount.value % Math.max(1, settings.value.longBreakInterval) === 0
          ? 'longBreak'
          : 'shortBreak'
    } else {
      await window.api.frond.pomodoro.addRecord({
        type: finishedMode,
        duration: totalDuration.value,
        completedAt: Date.now(),
        startedAt: startedAt.value ?? undefined
      })
      mode.value = 'work'
    }
    timeLeft.value = totalDuration.value
    startedAt.value = null
    await persistState()
    await loadAll()
    void syncRuntime()
    if (settings.value.notificationEnabled) {
      try {
        void window.api.notification.pomodoro('complete', `${MODE_LABEL[finishedMode]}结束`)
      } catch {
        /* 忽略通知失败 */
      }
    }
    const shouldAuto =
      mode.value === 'work' ? settings.value.autoStartWork : settings.value.autoStartBreak
    if (shouldAuto) await startTimer()
  } catch (error) {
    toast.error('记录番茄钟失败', { description: (error as Error).message })
  }
}

function skip(): void {
  stopTicker()
  status.value = 'idle'
  startedAt.value = null
  mode.value = mode.value === 'work' ? 'shortBreak' : 'work'
  timeLeft.value = totalDuration.value
  void syncRuntime()
  void persistState()
}

// ── 任务 ──
const newTaskTitle = ref('')
const newTaskEstimate = ref<number | null>(25)
const addingTask = ref(false)

async function addTask(): Promise<void> {
  const title = newTaskTitle.value.trim()
  if (!title) return
  addingTask.value = true
  try {
    const estimate = newTaskEstimate.value ? Math.round(newTaskEstimate.value * 60_000) : null
    const task = await window.api.frond.pomodoro.addTask(title, {
      estimateMs: estimate,
      projectId: currentProjectId.value
    })
    newTaskTitle.value = ''
    currentTaskId.value = task.id
    await loadAll()
  } catch (error) {
    toast.error('添加任务失败', { description: (error as Error).message })
  } finally {
    addingTask.value = false
  }
}

async function toggleTask(task: PomodoroTask): Promise<void> {
  try {
    if (task.completed) await window.api.frond.pomodoro.updateTask(task.id, { completed: false })
    else await window.api.frond.pomodoro.completeTask(task.id)
    await loadAll()
  } catch (error) {
    toast.error('更新任务失败', { description: (error as Error).message })
  }
}

async function removeTask(task: PomodoroTask): Promise<void> {
  try {
    await window.api.frond.pomodoro.deleteTask(task.id)
    if (currentTaskId.value === task.id) currentTaskId.value = null
    await loadAll()
  } catch (error) {
    toast.error('删除任务失败', { description: (error as Error).message })
  }
}

const unsubs: Array<() => void> = []
let runtimeSyncEnabled = false
const miniVisible = ref(false)

async function syncRuntime(overrides: Partial<PomodoroRuntimeSnapshot> = {}): Promise<void> {
  if (!runtimeSyncEnabled) return
  try {
    await window.api.frond.pomodoro.syncRuntime({
      mode: mode.value,
      status: status.value,
      timeLeftMs: Math.max(0, Math.round(timeLeft.value)),
      totalMs: totalDuration.value,
      taskTitle: activeTask.value?.title ?? '',
      projectName: activeProject.value?.name ?? '',
      todayCompleted: todayWorkCount.value,
      strictMode: false,
      ...overrides
    })
  } catch {
    /* 主进程状态同步失败不影响本地计时 */
  }
}

function handleRuntimeCommand(command: PomodoroRuntimeCommand): void {
  if (command === 'toggle') {
    if (status.value === 'running') pauseTimer()
    else void startTimer()
  } else if (command === 'skip') {
    skip()
  } else if (command === 'reset') {
    resetTimer()
  }
}

async function refreshMiniVisibility(): Promise<void> {
  try {
    miniVisible.value = await window.api.frond.pomodoro.miniIsVisible()
  } catch {
    /* 忽略查询失败 */
  }
}

async function toggleMiniWindow(): Promise<void> {
  try {
    miniVisible.value = await window.api.frond.pomodoro.miniToggle()
  } catch (error) {
    toast.error('切换迷你悬浮窗失败', { description: (error as Error).message })
  }
}

// ── 设置弹窗 ──
const settingsOpen = ref(false)
const settingsForm = reactive<PomodoroSettings>({ ...settings.value })
const newProjectName = ref('')
const shieldConfig = ref<ShieldConfigView>({
  enabled: false,
  apps: [],
  websites: [],
  mode: 'remind',
  supported: true,
  websiteBlockSupported: false,
  enforcementSupported: false
})
const shieldAppsText = ref('')
const shieldWebsitesText = ref('')
const shieldModeOptions = [
  { label: '仅遮罩提醒', value: 'remind' },
  { label: '隐藏被屏蔽应用（macOS）', value: 'hide' },
  { label: '退出被屏蔽应用（macOS）', value: 'quit' }
]

async function loadShieldConfig(): Promise<void> {
  try {
    const cfg = await window.api.frond.shield.getConfig()
    shieldConfig.value = cfg
    shieldAppsText.value = cfg.apps.join('\n')
    shieldWebsitesText.value = cfg.websites.join('\n')
  } catch (error) {
    toast.error('专注护盾配置加载失败', { description: (error as Error).message })
  }
}

async function openSettings(): Promise<void> {
  Object.assign(settingsForm, settings.value)
  await loadShieldConfig()
  settingsOpen.value = true
}

async function saveSettings(): Promise<void> {
  try {
    settings.value = await window.api.frond.pomodoro.saveSettings({
      workDuration: Math.max(1, Math.round(Number(settingsForm.workDuration) || 25)),
      shortBreakDuration: Math.max(1, Math.round(Number(settingsForm.shortBreakDuration) || 5)),
      longBreakDuration: Math.max(1, Math.round(Number(settingsForm.longBreakDuration) || 15)),
      longBreakInterval: Math.max(1, Math.round(Number(settingsForm.longBreakInterval) || 4)),
      soundEnabled: settingsForm.soundEnabled,
      notificationEnabled: settingsForm.notificationEnabled,
      autoStartBreak: settingsForm.autoStartBreak,
      autoStartWork: settingsForm.autoStartWork
    })
    const savedShield = await window.api.frond.shield.setConfig({
      enabled: shieldConfig.value.enabled,
      apps: parseShieldListText(shieldAppsText.value),
      websites: parseShieldListText(shieldWebsitesText.value),
      mode: shieldConfig.value.mode
    })
    shieldConfig.value = savedShield
    shieldAppsText.value = savedShield.apps.join('\n')
    shieldWebsitesText.value = savedShield.websites.join('\n')
    if (status.value === 'idle') timeLeft.value = totalDuration.value
    settingsOpen.value = false
    void syncRuntime()
    toast.success('番茄钟设置已保存')
  } catch (error) {
    toast.error('保存设置失败', { description: (error as Error).message })
  }
}

async function addProject(): Promise<void> {
  const name = newProjectName.value.trim()
  if (!name) return
  try {
    await window.api.frond.pomodoro.addProject(name)
    newProjectName.value = ''
    await loadAll()
  } catch (error) {
    toast.error('创建项目失败', { description: (error as Error).message })
  }
}

async function removeProject(project: PomodoroProject): Promise<void> {
  try {
    await window.api.frond.pomodoro.deleteProject(project.id)
    if (currentProjectId.value === project.id) currentProjectId.value = null
    await loadAll()
  } catch (error) {
    toast.error('删除项目失败', { description: (error as Error).message })
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

watch([currentTaskId, currentProjectId], () => {
  void syncRuntime()
})
watch(
  [
    () => settings.value.workDuration,
    () => settings.value.shortBreakDuration,
    () => settings.value.longBreakDuration,
    () => settings.value.longBreakInterval
  ],
  () => {
    if (status.value === 'idle') {
      timeLeft.value = totalDuration.value
      void syncRuntime()
    }
  }
)
onMounted(async () => {
  await loadAll()
  try {
    const states = await window.api.frond.pomodoro.timerStates()
    const saved = states[TIMER_PROJECT_KEY]
    if (saved && saved.status !== 'idle' && saved.status !== ('running' as string)) {
      mode.value = saved.mode
      timeLeft.value = Math.max(0, saved.timeLeft)
      currentTaskId.value = saved.currentTaskId
      consecutiveCount.value = saved.consecutiveCount
      status.value = 'paused'
    } else if (saved && saved.timeLeft > 0) {
      mode.value = saved.mode
      timeLeft.value = saved.timeLeft
      currentTaskId.value = saved.currentTaskId
      consecutiveCount.value = saved.consecutiveCount
    }
  } catch {
    /* 无持久状态从默认开始 */
  }
  unsubs.push(window.api.frond.pomodoro.onChanged(() => void loadAll()))
  unsubs.push(window.api.frond.pomodoro.onCommand(handleRuntimeCommand))
  window.addEventListener('focus', refreshMiniVisibility)
  await refreshMiniVisibility()
  runtimeSyncEnabled = true
  await syncRuntime()
  try {
    const pending = await window.api.frond.pomodoro.runtimeReady()
    for (const command of pending) handleRuntimeCommand(command)
  } catch {
    /* 命令队列不可用时仅丢失挂载前的一次操作 */
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', refreshMiniVisibility)
  const wasRunning = status.value === 'running'
  if (wasRunning) timeLeft.value = Math.max(0, targetEnd - Date.now())
  stopTicker()
  if (wasRunning) {
    status.value = 'paused'
    void syncRuntime()
  }
  runtimeSyncEnabled = false
  void persistState()
  void window.api.frond.pomodoro.runtimeUnready()
  for (const off of unsubs) off()
})
</script>

<template>
  <FrondPageLayout
    title="番茄钟"
    subtitle="专注计时 · 任务管理 · 统计与项目分布"
    icon="ic-toolbar-action"
  >
    <template #actions>
      <NButton size="small" @click="toggleMiniWindow">
        {{ miniVisible ? '隐藏迷你窗' : '迷你悬浮窗' }}
      </NButton>
      <NButton size="small" @click="openSettings">设置</NButton>
    </template>

    <div class="app-scroll h-full overflow-y-auto p-6">
      <div class="mx-auto grid max-w-[1100px] gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <!-- 计时主区 -->
        <section class="rounded-xl border border-line-subtle bg-surface-1 p-6">
          <div class="mb-4 flex items-center justify-center gap-2">
            <button
              v-for="m in ['work', 'shortBreak', 'longBreak'] as Mode[]"
              :key="m"
              class="rounded-full px-3 py-1 text-xs font-medium transition-colors"
              :class="
                mode === m ? 'bg-brand-500 text-white' : 'text-fg-secondary hover:bg-surface-hover'
              "
              @click="switchMode(m)"
            >
              {{ MODE_LABEL[m] }}
            </button>
          </div>

          <div class="flex flex-col items-center py-4">
            <div class="flex items-center gap-1.5 text-xs text-fg-muted">
              <span>连续完成 {{ consecutiveCount }} 个番茄</span>
              <span v-if="activeProject">· 项目：{{ activeProject.name }}</span>
              <span v-if="activeTask">· 任务：{{ activeTask.title }}</span>
            </div>
            <div
              class="my-4 font-mono text-[76px] font-semibold leading-none tracking-tight text-fg-primary tabular-nums"
            >
              {{ clockText }}
            </div>
            <NProgress
              type="line"
              :percentage="progress"
              :show-indicator="false"
              :height="6"
              class="w-full max-w-[420px]"
            />
            <div class="mt-6 flex items-center gap-2.5">
              <NButton v-if="status !== 'running'" type="primary" size="large" @click="startTimer">
                {{ status === 'paused' ? '继续' : '开始专注' }}
              </NButton>
              <NButton v-else size="large" @click="pauseTimer">暂停</NButton>
              <NButton size="large" quaternary @click="resetTimer">重置</NButton>
              <NButton size="large" quaternary @click="skip">跳过</NButton>
            </div>
          </div>

          <div class="mt-5 grid gap-3 border-t border-line-subtle pt-4 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">当前任务</label>
              <NSelect
                :value="currentTaskId ?? ''"
                :options="taskOptions"
                @update:value="(v: string) => (currentTaskId = v || null)"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">所属项目</label>
              <NSelect
                :value="currentProjectId ?? ''"
                :options="projectOptions"
                @update:value="(v: string) => (currentProjectId = v || null)"
              />
            </div>
          </div>

          <div class="mt-5 grid grid-cols-3 gap-3 text-center">
            <div class="rounded-lg bg-surface-2 px-3 py-2">
              <div class="text-xl font-semibold text-fg-primary">{{ todayWorkCount }}</div>
              <div class="text-2xs text-fg-muted">今日番茄</div>
            </div>
            <div class="rounded-lg bg-surface-2 px-3 py-2">
              <div class="text-xl font-semibold text-fg-primary">{{ todayWorkMinutes }} 分钟</div>
              <div class="text-2xs text-fg-muted">今日专注</div>
            </div>
            <div class="rounded-lg bg-surface-2 px-3 py-2">
              <div class="text-xl font-semibold text-fg-primary">{{ weekWorkCount }}</div>
              <div class="text-2xs text-fg-muted">本周番茄</div>
            </div>
          </div>

          <div class="mt-5 border-t border-line-subtle pt-4">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div class="text-xs font-medium text-fg-secondary">声景白噪音</div>
              <div class="text-2xs text-fg-muted">
                {{ soundscape === 'none' ? '未播放' : `播放中：${soundscapeLabel}` }}
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="s in soundOptions"
                :key="s.id"
                type="button"
                class="rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors"
                :class="
                  soundscape === s.id
                    ? 'border-brand-500 bg-brand-500 text-white'
                    : 'border-line-subtle text-fg-secondary hover:bg-surface-hover'
                "
                :aria-pressed="soundscape === s.id"
                @click="toggleSoundscape(s.id)"
              >
                {{ s.label }}
              </button>
              <button
                v-if="soundscape !== 'none'"
                type="button"
                class="rounded-full border border-line-subtle px-2.5 py-1 text-2xs text-fg-secondary hover:bg-surface-hover"
                @click="stopSoundscape()"
              >
                停止
              </button>
              <div class="ml-auto flex items-center gap-2">
                <span class="text-2xs text-fg-muted">音量</span>
                <NSlider
                  class="w-24"
                  :value="soundVolume"
                  :min="0"
                  :max="100"
                  :step="5"
                  :tooltip="false"
                  @update:value="(v: number) => setSoundscapeVolume(v)"
                />
                <span class="w-7 text-right text-2xs tabular-nums text-fg-muted">
                  {{ soundVolume }}%
                </span>
              </div>
            </div>
            <p class="mt-1 text-2xs text-fg-muted">
              纯 WebAudio 实时合成（雨声 / 海浪 / 森林 / 咖啡馆 /
              壁炉），无外部音频资源；离开页面自动停止。
            </p>
          </div>
        </section>

        <!-- 任务列表 -->
        <section class="flex flex-col rounded-xl border border-line-subtle bg-surface-1 p-4">
          <h2 class="mb-3 text-sm font-semibold text-fg-primary">待办任务</h2>
          <div class="mb-3 flex items-center gap-1.5">
            <NInput
              v-model:value="newTaskTitle"
              size="small"
              placeholder="添加任务，回车确认"
              @keyup.enter="addTask"
            />
            <NInputNumber
              v-model:value="newTaskEstimate"
              size="small"
              :min="1"
              :max="600"
              :show-button="false"
              placeholder="分钟"
              class="w-20"
            />
            <NButton size="small" type="primary" :loading="addingTask" @click="addTask"
              >添加</NButton
            >
          </div>
          <div class="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
            <NEmpty v-if="tasks.length === 0" size="small" description="还没有任务" class="mt-6" />
            <div
              v-for="task in tasks"
              :key="task.id"
              class="group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-hover"
              :class="task.id === currentTaskId ? 'bg-brand-500/10' : ''"
            >
              <NCheckbox :checked="task.completed" @update:checked="toggleTask(task)" />
              <button
                class="min-w-0 flex-1 truncate text-left text-[13px]"
                :class="task.completed ? 'text-fg-muted line-through' : 'text-fg-primary'"
                @click="currentTaskId = task.id"
              >
                {{ task.title }}
              </button>
              <NTag v-if="task.estimateMs" size="tiny" :bordered="false">
                {{ Math.round(task.estimateMs / 60_000) }}m
              </NTag>
              <button
                class="hidden text-fg-muted hover:text-danger-600 group-hover:block"
                aria-label="删除任务"
                @click="removeTask(task)"
              >
                ×
              </button>
            </div>
          </div>
        </section>

        <!-- 最近记录 -->
        <section class="rounded-xl border border-line-subtle bg-surface-1 p-4 lg:col-span-2">
          <h2 class="mb-3 text-sm font-semibold text-fg-primary">最近记录</h2>
          <NEmpty
            v-if="records.length === 0"
            size="small"
            description="完成第一个番茄后这里会出现记录"
          />
          <div v-else class="grid gap-1.5 sm:grid-cols-2">
            <div
              v-for="r in records"
              :key="r.id"
              class="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs"
            >
              <NTag size="tiny" :type="r.type === 'work' ? 'primary' : 'success'" :bordered="false">
                {{ MODE_LABEL[r.type] }}
              </NTag>
              <span class="min-w-0 flex-1 truncate text-fg-primary">{{
                r.taskTitle || '无关联任务'
              }}</span>
              <span class="text-fg-muted">{{ Math.round(r.duration / 60_000) }} 分钟</span>
              <span class="text-fg-muted">{{ formatTime(r.completedAt) }}</span>
            </div>
          </div>
        </section>

        <!-- 专注统计：最近 7 天趋势 / 项目分布 / 7×24 热力图 -->
        <PomodoroStatsPanel
          :trend="dailyTrend"
          :distribution="projectDistribution"
          :heatmap="heatmapCells"
        />
      </div>
    </div>

    <NModal
      v-model:show="settingsOpen"
      preset="card"
      title="番茄钟设置"
      :style="{ width: 'min(520px, 92vw)' }"
    >
      <div class="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">专注时长（分钟）</label>
            <NInputNumber
              :value="settingsForm.workDuration"
              :min="1"
              :max="180"
              class="w-full"
              @update:value="(v: number | null) => (settingsForm.workDuration = v ?? 25)"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">短休息（分钟）</label>
            <NInputNumber
              :value="settingsForm.shortBreakDuration"
              :min="1"
              :max="60"
              class="w-full"
              @update:value="(v: number | null) => (settingsForm.shortBreakDuration = v ?? 5)"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">长休息（分钟）</label>
            <NInputNumber
              :value="settingsForm.longBreakDuration"
              :min="1"
              :max="120"
              class="w-full"
              @update:value="(v: number | null) => (settingsForm.longBreakDuration = v ?? 15)"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs text-fg-secondary">长休息间隔（个番茄）</label>
            <NInputNumber
              :value="settingsForm.longBreakInterval"
              :min="1"
              :max="12"
              class="w-full"
              @update:value="(v: number | null) => (settingsForm.longBreakInterval = v ?? 4)"
            />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <NCheckbox v-model:checked="settingsForm.soundEnabled">提示音</NCheckbox>
          <NCheckbox v-model:checked="settingsForm.notificationEnabled">系统通知</NCheckbox>
          <NCheckbox v-model:checked="settingsForm.autoStartBreak">专注后自动开始休息</NCheckbox>
          <NCheckbox v-model:checked="settingsForm.autoStartWork">休息后自动开始专注</NCheckbox>
        </div>

        <div class="border-t border-line-subtle pt-3">
          <div class="mb-1 flex items-center justify-between">
            <div class="text-xs font-semibold text-fg-primary">专注护盾</div>
            <NCheckbox v-model:checked="shieldConfig.enabled" :disabled="!shieldConfig.supported">
              开启专注护盾
            </NCheckbox>
          </div>
          <p class="mb-2 text-2xs leading-relaxed text-fg-muted">
            工作计时进行中轮询前台应用，命中下方清单时弹出全屏遮罩；遮罩内可按 Esc 放行 60
            秒。切换到未被屏蔽的应用后遮罩自动消失。
          </p>
          <p
            v-if="!shieldConfig.supported"
            class="mb-2 rounded-md border border-warning/30 bg-warning/10 px-2 py-1.5 text-2xs leading-relaxed text-fg-secondary"
          >
            当前会话为 Wayland（或缺少 X11 DISPLAY），前台应用检测不可用，专注护盾已禁用。
          </p>
          <div class="mb-2">
            <label class="mb-1 block text-xs text-fg-secondary">拦截方式</label>
            <NSelect
              v-model:value="shieldConfig.mode"
              size="small"
              :options="shieldModeOptions"
              :disabled="!shieldConfig.enforcementSupported"
            />
            <p v-if="!shieldConfig.enforcementSupported" class="mt-1 text-2xs text-fg-muted">
              当前平台仅支持遮罩提醒；隐藏 / 退出应用的真拦截能力仅在 macOS 生效。
            </p>
          </div>
          <div class="grid gap-2 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">屏蔽应用（每行一个片段）</label>
              <NInput
                v-model:value="shieldAppsText"
                type="textarea"
                size="small"
                :autosize="{ minRows: 2, maxRows: 4 }"
                placeholder="例如：chrome&#10;steam"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-fg-secondary">屏蔽网站（仅 macOS）</label>
              <NInput
                v-model:value="shieldWebsitesText"
                type="textarea"
                size="small"
                :autosize="{ minRows: 2, maxRows: 4 }"
                :disabled="!shieldConfig.websiteBlockSupported"
                :placeholder="
                  shieldConfig.websiteBlockSupported
                    ? '例如：youtube.com'
                    : '当前平台暂不支持网站屏蔽'
                "
              />
            </div>
          </div>
          <p class="mt-1 text-2xs text-fg-muted">
            应用名 / 域名片段不区分大小写，每项最多 50 条；支持 Chrome、Safari、Edge 等浏览器 URL
            检测（仅 macOS）。
          </p>
        </div>

        <div class="border-t border-line-subtle pt-3">
          <div class="mb-2 text-xs font-semibold text-fg-primary">项目</div>
          <div class="mb-2 flex flex-wrap gap-1.5">
            <NTag v-for="p in projects" :key="p.id" size="small" closable @close="removeProject(p)">
              <span
                class="mr-1 inline-block size-2 rounded-full"
                :style="{ background: p.color }"
              />
              {{ p.name }}
            </NTag>
            <span v-if="projects.length === 0" class="text-xs text-fg-muted">暂无项目</span>
          </div>
          <div class="flex gap-1.5">
            <NInput
              v-model:value="newProjectName"
              size="small"
              placeholder="新项目名称"
              @keyup.enter="addProject"
            />
            <NButton size="small" @click="addProject">添加项目</NButton>
          </div>
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <NButton @click="settingsOpen = false">取消</NButton>
          <NButton type="primary" @click="saveSettings">保存</NButton>
        </div>
      </template>
    </NModal>
  </FrondPageLayout>
</template>
