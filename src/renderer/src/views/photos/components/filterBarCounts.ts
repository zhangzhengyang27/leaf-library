/**
 * FilterBar 计数模型：基于当前视图候选池的各维度实时计数（格式/评分/形状/比例/分辨率/时间/大小/时长/修改日期）。
 */
import { computed, onBeforeUnmount, ref, type ComputedRef } from 'vue'
import type { OrientationValue } from '@renderer/stores/libraryTabs'
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { Photo } from '../../../types/photo'
import {
  extOfFile,
  ratioMatches,
  matchImportTimePreset,
  RESOLUTION_MIN,
  shapeOf
} from '../composables/usePhotoFilters'
import { RATIO_PRESETS } from './filterBarModel'

export const TIME_PRESET_KEYS = ['today', 'yesterday', '7d', '30d', '90d', '365d'] as const
export type TimePresetKey = (typeof TIME_PRESET_KEYS)[number]
export const TIME_PRESET_LABEL: Record<TimePresetKey, string> = {
  today: '今日',
  yesterday: '昨日',
  '7d': '最近 7 日',
  '30d': '最近 30 日',
  '90d': '最近 90 日',
  '365d': '最近 365 日'
}
export const SIZE_PRESETS: Array<{ key: string; label: string; range: [number, number] }> = [
  { key: 'lt1', label: '< 1 MB', range: [0, 1_048_576] },
  { key: '1to10', label: '1 ~ 10 MB', range: [1_048_576, 10_485_760] },
  { key: '10to100', label: '10 ~ 100 MB', range: [10_485_760, 104_857_600] },
  { key: 'gt100', label: '> 100 MB', range: [104_857_600, Number.MAX_SAFE_INTEGER] }
]
export const DURATION_PRESETS: Array<{ key: string; label: string; range: [number, number] }> = [
  { key: 'lt30s', label: '< 30 秒', range: [0, 30_000] },
  { key: '30s5m', label: '30 秒 ~ 5 分钟', range: [30_000, 300_000] },
  { key: 'gt5m', label: '> 5 分钟', range: [300_000, Number.MAX_SAFE_INTEGER] }
]

export interface FilterBarCountsDeps {
  pool: ComputedRef<Photo[]>
  tab: ComputedRef<ReturnType<typeof useLibraryTabs>['active']>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createFilterBarCounts({ pool, tab }: FilterBarCountsDeps) {
  void tab
  // ── 阶段3：各维度选项实时计数（基于当前视图候选池，Eagle 弹层形态） ──

  const formatCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const p of pool.value) {
      const ext = extOfFile(p)
      if (!ext) continue
      out[ext] = (out[ext] ?? 0) + 1
    }
    return out
  })

  const ratingCounts = computed<Record<number, number>>(() => {
    const out: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    for (const p of pool.value) out[p.rating] = (out[p.rating] ?? 0) + 1
    return out
  })

  const shapeCounts = computed<Record<OrientationValue, number>>(() => {
    const c: Record<OrientationValue, number> = {
      landscape: 0,
      portrait: 0,
      square: 0,
      panoramic: 0,
      panoramicPortrait: 0
    }
    for (const p of pool.value) {
      const v = shapeOf(p)
      if (v) c[v]++
    }
    return c
  })

  const ratioCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const preset of RATIO_PRESETS) out[preset.label] = 0
    for (const p of pool.value) {
      for (const preset of RATIO_PRESETS) {
        if (ratioMatches(p, preset.ratio)) out[preset.label]++
      }
    }
    return out
  })

  const resolutionCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = { '1k': 0, '2k': 0, '4k': 0 }
    for (const p of pool.value) {
      const maxDim = Math.max(p.width ?? 0, p.height ?? 0)
      if (maxDim >= RESOLUTION_MIN['1k']) out['1k']++
      if (maxDim >= RESOLUTION_MIN['2k']) out['2k']++
      if (maxDim >= RESOLUTION_MIN['4k']) out['4k']++
    }
    return out
  })

  const timeCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const t of TIME_PRESET_KEYS) out[t] = 0
    for (const p of pool.value) {
      for (const t of TIME_PRESET_KEYS) {
        if (matchImportTimePreset(p, t)) out[t]++
      }
    }
    return out
  })

  const sizeCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const preset of SIZE_PRESETS) out[preset.key] = 0
    for (const p of pool.value) {
      for (const preset of SIZE_PRESETS) {
        if (p.fileSize >= preset.range[0] && p.fileSize <= preset.range[1]) out[preset.key]++
      }
    }
    return out
  })

  const durationCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const preset of DURATION_PRESETS) out[preset.key] = 0
    for (const p of pool.value) {
      if (p.durationMs == null) continue
      for (const preset of DURATION_PRESETS) {
        if (p.durationMs >= preset.range[0] && p.durationMs <= preset.range[1]) out[preset.key]++
      }
    }
    return out
  })

  // 「今日」边界的时间基准（审查 P3-49）：new Date() 非响应式，computed 缓存永不失效，
  // 跨午夜运行后「今日修改」仍是昨天零点；低频 tick 让边界至少每分钟对齐一次
  const nowTick = ref(Date.now())
  const midnightTimer = window.setInterval(() => {
    nowTick.value = Date.now()
  }, 60_000)
  onBeforeUnmount(() => window.clearInterval(midnightTimer))

  function dayStart(offsetDays: number): number {
    const base = new Date(nowTick.value)
    const today = base.setHours(0, 0, 0, 0)
    if (offsetDays === 0) return today
    return today - offsetDays * 86_400_000
  }
  const MOD_PRESETS = computed<Array<{ key: string; label: string; from: number }>>(() => [
    { key: 'today', label: '今日修改', from: dayStart(0) },
    { key: '7d', label: '最近 7 日修改', from: dayStart(7) },
    { key: '30d', label: '最近 30 日修改', from: dayStart(30) }
  ])
  const modCounts = computed<Record<string, number>>(() => {
    const out: Record<string, number> = {}
    for (const preset of MOD_PRESETS.value) out[preset.key] = 0
    for (const p of pool.value) {
      if (p.fsModifiedAt == null) continue
      for (const preset of MOD_PRESETS.value) {
        if (p.fsModifiedAt >= preset.from) out[preset.key]++
      }
    }
    return out
  })

  return {
    formatCounts,
    ratingCounts,
    shapeCounts,
    ratioCounts,
    resolutionCounts,
    timeCounts,
    sizeCounts,
    durationCounts,
    modCounts,
    dayStart,
    MOD_PRESETS
  }
}
