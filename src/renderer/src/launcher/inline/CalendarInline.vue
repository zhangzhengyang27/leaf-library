<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { CalendarEvent } from '@shared/frond/calendar'
import type { Reminder } from '@shared/frond/wire/data'
import {
  buildMonthGrid,
  countByLocalDay,
  dayBounds,
  localDayKey,
  monthDayKey,
  shiftMonth
} from '@shared/frond/calendarGrid'

/**
 * 启动器内联页「日历」：42 格月视图 + 选中日期的提醒/本地日程。
 * 提醒来自应用域 reminders 表，日程来自 Leaf calendar.range（本地 + 系统日历）。
 */
const emit = defineEmits<{ openRoute: [route: string]; openPage: [id: string] }>()

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const now = new Date()
const todayKey = localDayKey(now.getTime())
const calYear = ref(now.getFullYear())
const calMonth = ref(now.getMonth())
const selectedKey = ref(todayKey)
const reminders = ref<Reminder[]>([])
const events = ref<CalendarEvent[]>([])
const loading = ref(true)
const message = ref('')

const grid = computed(() => buildMonthGrid(calYear.value, calMonth.value))
const monthTitle = computed(() => `${calYear.value}年${calMonth.value + 1}月`)

const dayCounts = computed<Record<string, number>>(() => {
  const stamps: number[] = []
  for (const r of reminders.value) {
    if (r.isDeleted) continue
    const t = r.remindAt ?? r.dueAt
    if (t) stamps.push(t)
  }
  for (const ev of events.value) stamps.push(ev.startMs)
  return countByLocalDay(stamps)
})

const selectedDay = computed(() => grid.value.find((d) => d.dayKey === selectedKey.value) ?? null)
const selectedLabel = computed(() => {
  const d = selectedDay.value
  if (!d) return ''
  return `${d.year}年${d.month + 1}月${d.date}日 日程与提醒`
})

const dayEvents = computed(() => {
  const d = selectedDay.value
  if (!d) return []
  const { start, end } = dayBounds(d.timestamp)
  return events.value
    .filter((ev) => ev.startMs >= start && ev.startMs < end)
    .sort((a, b) => a.startMs - b.startMs)
})

const dayReminders = computed(() => {
  const d = selectedDay.value
  if (!d) return []
  const { start, end } = dayBounds(d.timestamp)
  return reminders.value
    .filter((r) => {
      if (r.isDeleted) return false
      const t = r.remindAt ?? r.dueAt
      return t !== null && t >= start && t < end
    })
    .sort((a, b) => (a.remindAt ?? a.dueAt ?? 0) - (b.remindAt ?? b.dueAt ?? 0))
})

function formatTime(ts: number | null): string {
  if (!ts) return ''
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function loadMonthData(): Promise<void> {
  loading.value = true
  try {
    const days = grid.value
    const rangeStart = days[0]?.timestamp ?? new Date(calYear.value, calMonth.value, 1).getTime()
    const rangeEnd = dayBounds(days[days.length - 1]?.timestamp ?? rangeStart).end
    const [list, calendarRes] = await Promise.all([
      window.api.frond.reminders.list({ isDeleted: false }),
      window.api.frond.calendar
        .range(rangeStart, rangeEnd)
        .catch(() => ({ events: [] as CalendarEvent[] }))
    ])
    reminders.value = list
    events.value = calendarRes.events
  } catch (e) {
    message.value = `读取日历失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
}

function selectDay(dayKey: string): void {
  selectedKey.value = dayKey
  message.value = ''
}

function goMonth(delta: number): void {
  const { year, month } = shiftMonth(calYear.value, calMonth.value, delta)
  calYear.value = year
  calMonth.value = month
  const today = new Date()
  selectedKey.value =
    year === today.getFullYear() && month === today.getMonth()
      ? todayKey
      : monthDayKey(year, month, 1)
  void loadMonthData()
}

function goToday(): void {
  const t = new Date()
  calYear.value = t.getFullYear()
  calMonth.value = t.getMonth()
  selectedKey.value = todayKey
  void loadMonthData()
}

async function toggleReminder(reminder: Reminder): Promise<void> {
  try {
    if (reminder.isCompleted) {
      await window.api.frond.reminders.uncomplete(reminder.id)
      message.value = `已恢复为未完成：${reminder.title}`
    } else {
      await window.api.frond.reminders.complete(reminder.id)
      message.value = `已完成提醒：${reminder.title}`
    }
    await loadMonthData()
  } catch (e) {
    message.value = `更新提醒失败：${e instanceof Error ? e.message : String(e)}`
  }
}

onMounted(() => void loadMonthData())
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
    <div class="flex shrink-0 items-center gap-1.5">
      <button
        class="rounded-md border border-line-subtle px-2 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        aria-label="上一月"
        @click="goMonth(-1)"
      >
        ‹
      </button>
      <div class="flex-1 text-xs font-semibold text-fg-primary">{{ monthTitle }}</div>
      <button
        class="rounded-md border border-line-subtle px-2 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        aria-label="下一月"
        @click="goMonth(1)"
      >
        ›
      </button>
      <button
        class="rounded-md border border-line-subtle px-2 py-1 text-2xs text-fg-secondary hover:bg-surface-hover"
        @click="goToday"
      >
        今天
      </button>
      <button
        class="rounded-md bg-brand-500 px-2 py-1 text-2xs font-medium text-white hover:bg-brand-600"
        @click="emit('openPage', 'form')"
      >
        ＋ 新建
      </button>
    </div>

    <div class="grid shrink-0 grid-cols-7 gap-1 text-center text-2xs text-fg-muted">
      <div v-for="w in WEEKDAYS" :key="w">{{ w }}</div>
    </div>

    <div class="grid shrink-0 grid-cols-7 gap-0.5">
      <button
        v-for="day in grid"
        :key="day.dayKey"
        class="relative flex h-7 flex-col items-center justify-center rounded-md text-xs transition-colors"
        :class="[
          day.dayKey === selectedKey
            ? 'bg-brand-500 text-white'
            : day.currentMonth
              ? 'text-fg-primary hover:bg-surface-hover'
              : 'text-fg-muted opacity-50 hover:bg-surface-hover',
          day.dayKey === todayKey && day.dayKey !== selectedKey ? 'ring-1 ring-brand-500' : ''
        ]"
        :data-day="day.dayKey"
        @click="selectDay(day.dayKey)"
      >
        <span>{{ day.date }}</span>
        <span v-if="(dayCounts[day.dayKey] ?? 0) > 0" class="flex h-1 items-center gap-0.5">
          <span
            v-for="n in Math.min(dayCounts[day.dayKey] ?? 0, 3)"
            :key="n"
            class="size-1 rounded-full"
            :class="day.dayKey === selectedKey ? 'bg-white' : 'bg-brand-500'"
          />
        </span>
      </button>
    </div>

    <div class="shrink-0 rounded-lg bg-surface-2 p-1.5">
      <div
        class="mb-1 flex items-center justify-between gap-2 text-2xs font-medium text-fg-secondary"
      >
        <span>{{ selectedLabel }}</span>
        <span v-if="loading" class="text-fg-muted">加载中…</span>
      </div>
      <div v-if="message" class="mb-1 text-2xs text-fg-muted">{{ message }}</div>

      <div
        v-if="!loading && dayEvents.length === 0 && dayReminders.length === 0"
        class="py-2 text-center text-2xs text-fg-muted"
      >
        当天暂无日程与提醒
      </div>

      <div class="space-y-1">
        <button
          v-for="ev in dayEvents"
          :key="`ev-${ev.id}`"
          class="flex w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-surface-hover"
          @click="emit('openRoute', '/calendar')"
        >
          <span class="w-10 shrink-0 text-2xs text-fg-muted">
            {{ ev.isAllDay ? '全天' : formatTime(ev.startMs) }}
          </span>
          <span class="min-w-0 flex-1 truncate text-xs font-medium text-fg-primary">
            {{ ev.title }}
          </span>
          <span class="shrink-0 text-2xs text-fg-muted">
            {{ ev.provider === 'system' ? '系统日历' : '本地日历' }}
          </span>
        </button>

        <button
          v-for="r in dayReminders"
          :key="`rm-${r.id}`"
          class="flex w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-surface-hover"
          @click="toggleReminder(r)"
        >
          <span
            class="flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px] leading-none"
            :class="
              r.isCompleted
                ? 'border-brand-500 bg-brand-500 text-white'
                : 'border-line-subtle text-transparent'
            "
          >
            ✓
          </span>
          <span
            class="min-w-0 flex-1 truncate text-xs text-fg-primary"
            :class="{ 'text-fg-muted line-through': r.isCompleted }"
          >
            {{ r.title }}
          </span>
          <span v-if="r.remindAt ?? r.dueAt" class="shrink-0 text-2xs text-fg-muted">
            {{ formatTime(r.remindAt ?? r.dueAt) }}
          </span>
        </button>
      </div>
    </div>
  </div>
</template>
