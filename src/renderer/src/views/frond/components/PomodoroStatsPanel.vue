<script setup lang="ts">
import { computed } from 'vue'
import type {
  DailyTrendPoint,
  HeatmapCell,
  ProjectDistributionPoint
} from '@shared/frond/wire/pomodoro'
import {
  buildHeatmapRows,
  heatLevel,
  heatmapSummary,
  type HeatLevel,
  type HeatmapRow
} from '../pomodoroStats'

const props = defineProps<{
  trend: DailyTrendPoint[]
  distribution: ProjectDistributionPoint[]
  heatmap: HeatmapCell[]
}>()

const hours = Array.from({ length: 24 }, (_, i) => i)

// Tailwind 主题色是 CSS 变量，`bg-brand-500/40` 这类透明度修饰符不会生效；
// 用 color-mix 直接基于 --brand-500 派生热度层级（Electron Chromium 原生支持）。
const levelStyle: Record<HeatLevel, { backgroundColor: string }> = {
  0: { backgroundColor: 'color-mix(in srgb, var(--text-muted) 14%, transparent)' },
  1: { backgroundColor: 'color-mix(in srgb, var(--brand-500) 22%, transparent)' },
  2: { backgroundColor: 'color-mix(in srgb, var(--brand-500) 42%, transparent)' },
  3: { backgroundColor: 'color-mix(in srgb, var(--brand-500) 65%, transparent)' },
  4: { backgroundColor: 'var(--brand-500)' }
}
const LEVEL_LEGEND = [levelStyle[1], levelStyle[2], levelStyle[3], levelStyle[4]]

const rows = computed(() => buildHeatmapRows(props.heatmap))
const summary = computed(() => heatmapSummary(props.heatmap))
const trendMax = computed(() => Math.max(1, ...props.trend.map((p) => p.workMinutes)))
const distributionTotal = computed(() =>
  Math.max(
    1,
    props.distribution.reduce((sum, p) => sum + p.workMinutes, 0)
  )
)

function barHeight(minutes: number): string {
  const px = Math.round((Math.max(0, minutes) / trendMax.value) * 48)
  return `${Math.max(minutes > 0 ? 4 : 2, px)}px`
}

function cellTitle(row: HeatmapRow, hour: number): string {
  const minutes = row.byHour.get(hour) ?? 0
  return `${row.date} ${String(hour).padStart(2, '0')}:00 · ${
    minutes > 0 ? `专注 ${minutes} 分钟` : '无专注'
  }`
}

function distributionWidth(minutes: number): string {
  return `${Math.max(2, Math.round((minutes / distributionTotal.value) * 100))}%`
}
</script>

<template>
  <section class="min-w-0 rounded-xl border border-line-subtle bg-surface-1 p-4 lg:col-span-2">
    <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="text-sm font-semibold text-fg-primary">专注统计</h2>
      <span class="text-2xs text-fg-muted">
        最近 7 天 · 专注 {{ summary.totalMinutes }} 分钟{{
          summary.peak
            ? ` · 峰值 ${summary.peak.date} ${String(summary.peak.hour).padStart(2, '0')}:00（${summary.peak.workMinutes} 分钟）`
            : ''
        }}
      </span>
    </div>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div>
        <h3 class="text-xs font-semibold text-fg-secondary">最近 7 天趋势</h3>
        <div v-if="trend.length === 0" class="py-4 text-xs text-fg-muted">暂无趋势数据</div>
        <div v-else class="mt-2 flex items-end gap-1.5">
          <div
            v-for="p in trend"
            :key="p.date"
            class="flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
            :title="`${p.date} 专注 ${p.workMinutes} 分钟 · 番茄 ${p.completedPomodoros} · 完成任务 ${p.completedTasks}`"
          >
            <span class="text-2xs tabular-nums text-fg-muted">
              {{ p.workMinutes > 0 ? p.workMinutes : '' }}
            </span>
            <div
              class="w-full max-w-[28px] rounded-t-sm"
              :style="{
                height: barHeight(p.workMinutes),
                backgroundColor: 'var(--brand-500)',
                opacity: p.workMinutes > 0 ? 0.75 : 0.25
              }"
            />
            <span class="text-2xs tabular-nums text-fg-muted">{{ p.date.slice(5) }}</span>
          </div>
        </div>
      </div>

      <div>
        <h3 class="text-xs font-semibold text-fg-secondary">项目分布</h3>
        <div v-if="distribution.length === 0" class="py-4 text-xs text-fg-muted">
          最近 7 天暂无项目专注记录
        </div>
        <div v-else class="mt-2 space-y-2">
          <div v-for="p in distribution" :key="p.projectId ?? 'none'">
            <div class="mb-0.5 flex items-center justify-between gap-2 text-2xs">
              <span class="truncate text-fg-secondary">{{ p.projectName }}</span>
              <span class="shrink-0 tabular-nums text-fg-muted">
                {{ p.workMinutes }} 分钟 · {{ p.completedPomodoros }} 个
              </span>
            </div>
            <div class="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                class="h-full rounded-full"
                :style="{ width: distributionWidth(p.workMinutes), background: p.color }"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="mt-4 border-t border-line-subtle pt-3">
      <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-xs font-semibold text-fg-secondary">专注热力</h3>
        <span class="text-2xs text-fg-muted">7×24 · 行=星期，列=小时（0–23）</span>
      </div>
      <div v-if="rows.length === 0" class="py-3 text-xs text-fg-muted">还没有分时专注记录</div>
      <div v-else class="overflow-x-auto">
        <div
          class="grid w-full min-w-[520px] items-center gap-[3px]"
          :style="{ gridTemplateColumns: '28px repeat(24, minmax(0, 1fr))' }"
        >
          <span />
          <span
            v-for="h in hours"
            :key="`h-${h}`"
            class="text-center text-2xs leading-none text-fg-muted"
          >
            {{ h % 6 === 0 ? h : '' }}
          </span>
          <template v-for="row in rows" :key="`d-${row.day}`">
            <span class="text-2xs leading-none text-fg-muted">{{ row.weekday }}</span>
            <span
              v-for="h in hours"
              :key="`c-${row.day}-${h}`"
              class="h-3 rounded-sm"
              :style="levelStyle[heatLevel(row.byHour.get(h) ?? 0, summary.maxMinutes)]"
              :title="cellTitle(row, h)"
            />
          </template>
        </div>
      </div>
      <div class="mt-2 flex items-center justify-end gap-1 text-2xs text-fg-muted">
        少
        <span
          v-for="(style, idx) in LEVEL_LEGEND"
          :key="idx"
          class="size-2.5 rounded-sm"
          :style="style"
        />
        多
      </div>
    </div>
  </section>
</template>
