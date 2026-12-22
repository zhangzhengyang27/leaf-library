<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { NButton, NCheckbox, NInput, NModal, NPopconfirm, NSelect, NTag } from 'naive-ui'
import FrondPageLayout from '@components/frond/FrondPageLayout.vue'
import { useToast } from '@composables/useToast'
import {
  buildMonthGrid,
  monthRangeMs,
  type CalendarEvent,
  type CalendarEventInput,
  type CalendarProvider,
  type CalendarStatus
} from '@shared/frond/calendar'

const toast = useToast()
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

const now = new Date()
const viewYear = ref(now.getFullYear())
const viewMonth = ref(now.getMonth())

const events = ref<CalendarEvent[]>([])
const upcoming = ref<CalendarEvent[]>([])
const status = ref<CalendarStatus>({
  auth: 'unsupported',
  systemSupported: false,
  autoJoinEnabled: false
})
const loading = ref(false)
const saving = ref(false)

const grid = computed(() => buildMonthGrid(viewYear.value, viewMonth.value, new Date()))
const monthLabel = computed(() => `${viewYear.value} 年 ${viewMonth.value + 1} 月`)

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function dateKeyOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function dayRange(key: string): { fromMs: number; toMs: number } {
  const [y, m, d] = key.split('-').map(Number)
  const from = new Date(y!, m! - 1, d!).getTime()
  const to = new Date(y!, m! - 1, d! + 1).getTime()
  return { fromMs: from, toMs: to }
}

function eventsForDay(key: string): CalendarEvent[] {
  const { fromMs, toMs } = dayRange(key)
  return events.value
    .filter((e) => e.startMs < toMs && e.endMs > fromMs)
    .sort((a, b) => Number(b.isAllDay) - Number(a.isAllDay) || a.startMs - b.startMs)
}

function timeHM(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function dateLabel(ms: number): string {
  const d = new Date(ms)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function eventTimeLabel(ev: CalendarEvent): string {
  if (ev.isAllDay) {
    const last = dateLabel(ev.endMs - 1)
    return dateLabel(ev.startMs) === last
      ? `${dateLabel(ev.startMs)} 全天`
      : `${dateLabel(ev.startMs)}–${last} 全天`
  }
  const sameDay = dateKeyOf(ev.startMs) === dateKeyOf(ev.endMs - 1)
  return sameDay
    ? `${timeHM(ev.startMs)}–${timeHM(ev.endMs)}`
    : `${dateLabel(ev.startMs)} ${timeHM(ev.startMs)} – ${dateLabel(ev.endMs)} ${timeHM(ev.endMs)}`
}

function eventFullTime(ev: CalendarEvent): string {
  if (ev.isAllDay) {
    return `${dateKeyOf(ev.startMs)} 全天（至 ${dateKeyOf(ev.endMs - 1)}）`
  }
  return `${dateKeyOf(ev.startMs)} ${timeHM(ev.startMs)} – ${dateKeyOf(ev.endMs)} ${timeHM(ev.endMs)}`
}

async function loadAll(): Promise<void> {
  loading.value = true
  try {
    const { fromMs, toMs } = monthRangeMs(viewYear.value, viewMonth.value)
    const [rangeRes, scheduleRes, statusRes] = await Promise.all([
      window.api.frond.calendar.range(fromMs, toMs),
      window.api.frond.calendar.schedule(7),
      window.api.frond.calendar.status()
    ])
    events.value = rangeRes.events
    upcoming.value = scheduleRes.events
    status.value = statusRes
  } catch (e) {
    toast.error('加载日程失败', { description: (e as Error).message })
  } finally {
    loading.value = false
  }
}

function shiftMonth(delta: number): void {
  const d = new Date(viewYear.value, viewMonth.value + delta, 1)
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
  void loadAll()
}

function goToday(): void {
  const d = new Date()
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
  void loadAll()
}

// ── 新建 / 编辑表单 ──
const formOpen = ref(false)
const editing = ref<CalendarEvent | null>(null)
const form = reactive({
  title: '',
  startLocal: '',
  endLocal: '',
  isAllDay: false,
  location: '',
  notes: '',
  url: '',
  provider: 'local' as CalendarProvider
})

function toLocalInput(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function localInputToMs(value: string): number {
  if (!value) return 0
  const t = new Date(value).getTime()
  return Number.isFinite(t) ? t : 0
}

const providerOptions = computed(() => [
  { label: '本地日历（跨平台）', value: 'local' },
  {
    label: status.value.systemSupported
      ? status.value.auth === 'authorized'
        ? '系统日历（macOS EventKit）'
        : '系统日历（需先授权）'
      : '系统日历（仅 macOS 支持）',
    value: 'system',
    disabled: !status.value.systemSupported || status.value.auth !== 'authorized'
  }
])

function openCreate(dateKey?: string): void {
  editing.value = null
  const base = dateKey ? new Date(`${dateKey}T09:00:00`) : new Date()
  let start: number
  if (dateKey) {
    start = base.getTime()
  } else {
    const next = new Date()
    next.setMinutes(0, 0, 0)
    next.setHours(next.getHours() + 1)
    start = next.getTime()
  }
  form.title = ''
  form.startLocal = toLocalInput(start)
  form.endLocal = toLocalInput(start + 3600_000)
  form.isAllDay = false
  form.location = ''
  form.notes = ''
  form.url = ''
  form.provider = 'local'
  formOpen.value = true
}

function openEdit(ev: CalendarEvent): void {
  editing.value = ev
  form.title = ev.title
  form.startLocal = toLocalInput(ev.startMs)
  form.endLocal = toLocalInput(ev.endMs)
  form.isAllDay = ev.isAllDay
  form.location = ev.location
  form.notes = ev.notes
  form.url = ev.url
  form.provider = ev.provider
  detailOpen.value = false
  formOpen.value = true
}

function buildInput(): CalendarEventInput | null {
  if (!form.title.trim()) {
    toast.warning('请填写日程标题')
    return null
  }
  let startMs: number
  let endMs: number
  if (form.isAllDay) {
    const startDay = form.startLocal.slice(0, 10)
    const endDay = form.endLocal.slice(0, 10) || startDay
    const s = new Date(`${startDay}T00:00:00`)
    const e = new Date(`${endDay}T00:00:00`)
    e.setDate(e.getDate() + 1)
    startMs = s.getTime()
    endMs = e.getTime()
  } else {
    startMs = localInputToMs(form.startLocal)
    endMs = localInputToMs(form.endLocal)
  }
  if (!startMs || !endMs) {
    toast.warning('请填写开始和结束时间')
    return null
  }
  if (endMs <= startMs) {
    toast.warning('结束时间必须晚于开始时间')
    return null
  }
  return {
    title: form.title.trim(),
    startMs,
    endMs,
    isAllDay: form.isAllDay,
    location: form.location.trim(),
    notes: form.notes.trim(),
    url: form.url.trim()
  }
}

async function saveEvent(): Promise<void> {
  const input = buildInput()
  if (!input) return
  saving.value = true
  try {
    const res = editing.value
      ? await window.api.frond.calendar.updateEvent(editing.value.id, input)
      : await window.api.frond.calendar.createEvent(input, form.provider)
    if (!res.ok) {
      toast.error('保存日程失败', { description: res.error ?? '未知错误' })
      return
    }
    toast.success(editing.value ? '日程已更新' : '日程已创建')
    formOpen.value = false
    await loadAll()
  } finally {
    saving.value = false
  }
}

// ── 详情 / 某日全部 / 删除 ──
const detailOpen = ref(false)
const selected = ref<CalendarEvent | null>(null)
const dayOpen = ref(false)
const dayKey = ref('')

function openDetail(ev: CalendarEvent): void {
  selected.value = ev
  detailOpen.value = true
}

function openDetailFromDay(ev: CalendarEvent): void {
  dayOpen.value = false
  openDetail(ev)
}

function createFromDay(): void {
  const key = dayKey.value
  dayOpen.value = false
  openCreate(key)
}

function openDay(key: string): void {
  dayKey.value = key
  dayOpen.value = true
}

const dayEvents = computed(() => (dayKey.value ? eventsForDay(dayKey.value) : []))
const dayTitle = computed(() => {
  if (!dayKey.value) return ''
  const [y, m, d] = dayKey.value.split('-')
  return `${y} 年 ${Number(m)} 月 ${Number(d)} 日`
})

async function deleteEvent(ev: CalendarEvent): Promise<void> {
  if (!ev.id) return
  const res = await window.api.frond.calendar.deleteEvent(ev.id)
  if (!res.ok) {
    toast.error('删除日程失败', { description: res.error ?? '未知错误' })
    return
  }
  toast.success('日程已删除')
  detailOpen.value = false
  dayOpen.value = false
  await loadAll()
}

async function joinMeeting(ev: CalendarEvent): Promise<void> {
  if (!ev.meeting) return
  const ok = await window.api.frond.launcher.openExternal(ev.meeting.url)
  if (!ok) toast.error('打开会议链接失败')
}

async function toggleAutoJoin(enabled: boolean): Promise<void> {
  const next = await window.api.frond.calendar.setAutoJoin(enabled)
  status.value = { ...status.value, autoJoinEnabled: next }
  toast.success(next ? '已开启会议自动入会' : '已关闭会议自动入会')
}

async function requestSystemAccess(): Promise<void> {
  const res = await window.api.frond.calendar.requestAccess()
  toast.info(res.fired ? '已请求系统日历权限，授权后自动刷新' : '无法发起授权请求')
  setTimeout(() => void loadAll(), 1200)
}

const systemHint = computed(() => {
  if (!status.value.systemSupported) {
    return '当前平台使用本地日历存储（跨平台可用）；macOS 上可额外接入系统日历（EventKit）。'
  }
  if (status.value.auth === 'authorized') {
    return '系统日历已授权：月视图同时显示本地事件与 macOS 日历事件。'
  }
  if (status.value.auth === 'denied') {
    return '系统日历权限被拒绝：可在「系统设置 → 隐私与安全性 → 日历」中开启后重新检测。'
  }
  return '尚未授权系统日历：点击「授权系统日历」拉起系统弹窗，同意后可读写系统日历。'
})

let unsubCalendar: (() => void) | null = null

onMounted(() => {
  void loadAll()
  unsubCalendar = window.api.frond.calendar.onChanged(() => void loadAll())
})

onBeforeUnmount(() => {
  if (unsubCalendar) unsubCalendar()
})
</script>

<template>
  <FrondPageLayout
    title="日历"
    subtitle="月视图 · 本地与系统日程 · 会议链接识别与自动入会"
    icon="ic-toolbar-action"
  >
    <div class="app-scroll h-full overflow-y-auto p-6">
      <div class="mx-auto max-w-[1180px] space-y-4">
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <!-- 月视图 -->
          <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
            <div class="mb-3 flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <NButton quaternary size="small" aria-label="上个月" @click="shiftMonth(-1)">
                  ‹
                </NButton>
                <h2 class="min-w-[112px] text-center text-sm font-semibold text-fg-primary">
                  {{ monthLabel }}
                </h2>
                <NButton quaternary size="small" aria-label="下个月" @click="shiftMonth(1)">
                  ›
                </NButton>
                <NButton size="small" secondary @click="goToday">今天</NButton>
              </div>
              <div class="flex items-center gap-2">
                <span v-if="loading" class="text-xs text-fg-muted">加载中…</span>
                <NButton type="primary" size="small" @click="openCreate()">新建日程</NButton>
              </div>
            </div>

            <div class="grid grid-cols-7 gap-1 text-center text-xs font-medium text-fg-muted">
              <div v-for="w in WEEKDAYS" :key="w" class="py-1">{{ w }}</div>
            </div>
            <div class="grid grid-cols-7 gap-1">
              <div
                v-for="cell in grid"
                :key="cell.dateKey"
                class="group min-h-[92px] cursor-pointer rounded-lg border p-1.5 text-left transition-colors"
                :class="[
                  cell.inMonth
                    ? 'border-line-subtle bg-surface-0 hover:border-brand-500/50'
                    : 'border-line-subtle/60 bg-surface-0/40',
                  cell.isToday ? 'border-brand-500/70 ring-1 ring-brand-500/30' : ''
                ]"
                :data-date="cell.dateKey"
                @click="openCreate(cell.dateKey)"
              >
                <div class="flex items-center justify-between">
                  <span
                    class="flex size-6 items-center justify-center rounded-full text-xs"
                    :class="[
                      cell.isToday
                        ? 'bg-brand-500 font-semibold text-white'
                        : cell.inMonth
                          ? 'text-fg-primary'
                          : 'text-fg-muted'
                    ]"
                  >
                    {{ cell.day }}
                  </span>
                  <span v-if="eventsForDay(cell.dateKey).length > 0" class="text-2xs text-fg-muted">
                    {{ eventsForDay(cell.dateKey).length }}
                  </span>
                </div>
                <div class="mt-1 space-y-1">
                  <button
                    v-for="(ev, idx) in eventsForDay(cell.dateKey).slice(0, 2)"
                    :key="ev.id || `${cell.dateKey}-${idx}`"
                    type="button"
                    class="block w-full truncate rounded px-1.5 py-0.5 text-left text-2xs transition-colors"
                    :class="
                      ev.provider === 'system'
                        ? 'bg-surface-2 text-fg-secondary hover:bg-surface-3'
                        : 'bg-brand-500/10 text-brand-600 hover:bg-brand-500/20 dark:text-brand-400'
                    "
                    :title="`${eventTimeLabel(ev)} ${ev.title}`"
                    @click.stop="openDetail(ev)"
                  >
                    <span v-if="!ev.isAllDay" class="mr-1 opacity-75">{{
                      timeHM(ev.startMs)
                    }}</span>
                    {{ ev.title }}
                  </button>
                  <button
                    v-if="eventsForDay(cell.dateKey).length > 2"
                    type="button"
                    class="block w-full rounded px-1.5 py-0.5 text-left text-2xs text-fg-muted hover:bg-surface-2 hover:text-fg-primary"
                    @click.stop="openDay(cell.dateKey)"
                  >
                    +{{ eventsForDay(cell.dateKey).length - 2 }} 项
                  </button>
                </div>
              </div>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-3 text-2xs text-fg-muted">
              <span class="inline-flex items-center gap-1">
                <span class="inline-block size-2 rounded-sm bg-brand-500/60" /> 本地日历
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="inline-block size-2 rounded-sm bg-fg-muted" /> 系统日历（macOS）
              </span>
              <span>点击日期空白处快速新建；点击事件查看详情与会议链接</span>
            </div>
          </section>

          <!-- 右侧：近期日程 + 自动入会 + 平台状态 -->
          <div class="space-y-4">
            <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
              <h2 class="mb-3 text-sm font-semibold text-fg-primary">近期日程（未来 7 天）</h2>
              <div v-if="upcoming.length === 0" class="py-6 text-center text-xs text-fg-muted">
                未来 7 天暂无日程
              </div>
              <div v-else class="space-y-2">
                <div
                  v-for="(ev, idx) in upcoming"
                  :key="ev.id || `up-${idx}`"
                  class="cursor-pointer rounded-lg border border-line-subtle bg-surface-0 px-3 py-2 hover:border-brand-500/50"
                  @click="openDetail(ev)"
                >
                  <div class="flex items-start justify-between gap-2">
                    <span class="truncate text-sm font-medium text-fg-primary">{{ ev.title }}</span>
                    <NTag
                      size="tiny"
                      :bordered="false"
                      :type="ev.provider === 'system' ? 'default' : 'info'"
                    >
                      {{ ev.provider === 'system' ? '系统' : '本地' }}
                    </NTag>
                  </div>
                  <div class="mt-0.5 text-xs text-fg-secondary">
                    {{ dateLabel(ev.startMs) }} · {{ eventTimeLabel(ev) }}
                  </div>
                  <div v-if="ev.location" class="mt-0.5 truncate text-2xs text-fg-muted">
                    {{ ev.location }}
                  </div>
                  <div v-if="ev.meeting" class="mt-1.5 flex items-center gap-2">
                    <NTag size="tiny" type="success" :bordered="false">
                      {{ ev.meeting.provider }}
                    </NTag>
                    <NButton size="tiny" type="primary" secondary @click.stop="joinMeeting(ev)">
                      加入会议
                    </NButton>
                  </div>
                </div>
              </div>
            </section>

            <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
              <h2 class="mb-2 text-sm font-semibold text-fg-primary">自动入会</h2>
              <NCheckbox :checked="status.autoJoinEnabled" @update:checked="toggleAutoJoin">
                会议开始后 1 分钟内自动打开会议链接
              </NCheckbox>
              <p class="mt-2 text-xs leading-relaxed text-fg-muted">
                每场会议只自动打开一次；开启后后台每 15 秒检查一次「下一个会议」，识别 Zoom / Teams
                / Meet / Webex 等服务商链接。
              </p>
            </section>

            <section class="rounded-xl border border-line-subtle bg-surface-1 p-4">
              <div class="mb-2 flex items-center justify-between">
                <h2 class="text-sm font-semibold text-fg-primary">系统日历</h2>
                <NButton
                  v-if="status.systemSupported && status.auth !== 'authorized'"
                  size="tiny"
                  secondary
                  type="primary"
                  @click="requestSystemAccess"
                >
                  授权系统日历
                </NButton>
              </div>
              <p class="text-xs leading-relaxed text-fg-muted">{{ systemHint }}</p>
            </section>
          </div>
        </div>
      </div>
    </div>

    <!-- 新建 / 编辑弹窗 -->
    <NModal
      v-model:show="formOpen"
      preset="card"
      :title="editing ? '编辑日程' : '新建日程'"
      style="width: 540px"
      :mask-closable="false"
    >
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs text-fg-secondary">标题</label>
          <NInput v-model:value="form.title" placeholder="例如：项目周会" />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-secondary">
            {{ form.isAllDay ? '开始日期' : '开始时间' }}
          </label>
          <input
            v-model="form.startLocal"
            :type="form.isAllDay ? 'date' : 'datetime-local'"
            class="w-full rounded-md border border-line-default bg-surface-1 px-3 py-2 text-sm text-fg-primary outline-none focus:border-brand-500"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-secondary">
            {{ form.isAllDay ? '结束日期（含当天）' : '结束时间' }}
          </label>
          <input
            v-model="form.endLocal"
            :type="form.isAllDay ? 'date' : 'datetime-local'"
            class="w-full rounded-md border border-line-default bg-surface-1 px-3 py-2 text-sm text-fg-primary outline-none focus:border-brand-500"
          />
        </div>
        <div class="flex items-center gap-2 sm:col-span-2">
          <NCheckbox v-model:checked="form.isAllDay">全天事件</NCheckbox>
        </div>
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs text-fg-secondary">
            会议链接（可选，也可写在位置 / 备注里自动识别）
          </label>
          <NInput v-model:value="form.url" placeholder="https://zoom.us/j/..." />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-secondary">地点（可选）</label>
          <NInput v-model:value="form.location" placeholder="会议室 / 地址" />
        </div>
        <div>
          <label class="mb-1 block text-xs text-fg-secondary">写入到</label>
          <NSelect
            v-model:value="form.provider"
            :options="providerOptions"
            :disabled="editing !== null"
          />
        </div>
        <div class="sm:col-span-2">
          <label class="mb-1 block text-xs text-fg-secondary">备注（可选）</label>
          <NInput
            v-model:value="form.notes"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            placeholder="补充说明"
          />
        </div>
      </div>
      <p v-if="editing && editing.provider === 'local'" class="mt-2 text-2xs text-fg-muted">
        编辑本地日程；如需改用系统日历，请新建一条系统日历事件。
      </p>
      <template #footer>
        <div class="flex justify-end gap-2">
          <NButton @click="formOpen = false">取消</NButton>
          <NButton type="primary" :loading="saving" @click="saveEvent">
            {{ editing ? '保存修改' : '创建日程' }}
          </NButton>
        </div>
      </template>
    </NModal>

    <!-- 事件详情弹窗 -->
    <NModal v-model:show="detailOpen" preset="card" title="日程详情" style="width: 460px">
      <div v-if="selected" class="space-y-2.5 text-sm">
        <div class="flex items-start justify-between gap-2">
          <h3 class="text-base font-semibold text-fg-primary">{{ selected.title }}</h3>
          <NTag
            size="small"
            :bordered="false"
            :type="selected.provider === 'system' ? 'default' : 'info'"
          >
            {{ selected.provider === 'system' ? '系统日历' : '本地日历' }}
          </NTag>
        </div>
        <div class="text-fg-secondary">{{ eventFullTime(selected) }}</div>
        <div v-if="selected.location" class="text-fg-secondary">
          <span class="text-fg-muted">地点：</span>{{ selected.location }}
        </div>
        <div v-if="selected.notes" class="whitespace-pre-wrap text-fg-secondary">
          <span class="text-fg-muted">备注：</span>{{ selected.notes }}
        </div>
        <div v-if="selected.meeting" class="rounded-lg border border-line-subtle bg-surface-0 p-3">
          <div class="mb-1.5 flex items-center gap-2 text-xs text-fg-muted">
            <NTag size="tiny" type="success" :bordered="false">
              {{ selected.meeting.provider }}
            </NTag>
            <span class="truncate">{{ selected.meeting.url }}</span>
          </div>
          <NButton size="small" type="primary" @click="joinMeeting(selected)">加入会议</NButton>
        </div>
        <div v-else class="text-xs text-fg-muted">未在链接 / 地点 / 备注中识别到会议链接。</div>
      </div>
      <template #footer>
        <div class="flex items-center justify-between gap-2">
          <NPopconfirm @positive-click="selected && deleteEvent(selected)">
            <template #trigger>
              <NButton size="small" type="error" secondary :disabled="!selected?.id">删除</NButton>
            </template>
            确认删除这条日程？
          </NPopconfirm>
          <div class="flex gap-2">
            <NButton size="small" @click="detailOpen = false">关闭</NButton>
            <NButton
              size="small"
              type="primary"
              secondary
              :disabled="!selected?.id"
              @click="selected && openEdit(selected)"
            >
              编辑
            </NButton>
          </div>
        </div>
      </template>
    </NModal>

    <!-- 某日全部事件弹窗 -->
    <NModal v-model:show="dayOpen" preset="card" :title="dayTitle" style="width: 460px">
      <div v-if="dayEvents.length === 0" class="py-6 text-center text-xs text-fg-muted">
        这一天暂无日程
      </div>
      <div v-else class="space-y-2">
        <div
          v-for="(ev, idx) in dayEvents"
          :key="ev.id || `day-${idx}`"
          class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface-0 px-3 py-2 hover:border-brand-500/50"
          @click="openDetailFromDay(ev)"
        >
          <div class="min-w-0">
            <div class="truncate text-sm font-medium text-fg-primary">{{ ev.title }}</div>
            <div class="text-xs text-fg-secondary">{{ eventTimeLabel(ev) }}</div>
          </div>
          <NTag v-if="ev.meeting" size="tiny" type="success" :bordered="false">会议</NTag>
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <NButton size="small" @click="dayOpen = false">关闭</NButton>
          <NButton size="small" type="primary" @click="createFromDay"> 当天新建 </NButton>
        </div>
      </template>
    </NModal>
  </FrondPageLayout>
</template>
