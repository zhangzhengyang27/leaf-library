<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  POMODORO_MODE_LABEL,
  createDefaultPomodoroSnapshot,
  formatPomodoroClock,
  type PomodoroRuntimeSnapshot
} from '@shared/frond/pomodoroRuntime'

const snapshot = ref<PomodoroRuntimeSnapshot>(createDefaultPomodoroSnapshot())
const RING_RADIUS = 26
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const MODE_ICON: Record<PomodoroRuntimeSnapshot['mode'], string> = {
  work: '🍅',
  shortBreak: '☕',
  longBreak: '🌿'
}

const MODE_COLOR: Record<PomodoroRuntimeSnapshot['mode'], string> = {
  work: '#fb7185',
  shortBreak: '#34d399',
  longBreak: '#38bdf8'
}

const clockText = computed(() => formatPomodoroClock(snapshot.value.timeLeftMs))
const modeLabel = computed(() => {
  const paused = snapshot.value.status === 'paused' ? ' · 已暂停' : ''
  return `${POMODORO_MODE_LABEL[snapshot.value.mode]}${paused}`
})
const accent = computed(() => MODE_COLOR[snapshot.value.mode])
const remainingRatio = computed(() => {
  const total = snapshot.value.totalMs
  if (total <= 0) return 0
  return Math.min(1, Math.max(0, snapshot.value.timeLeftMs / total))
})
const dashOffset = computed(() => RING_CIRCUMFERENCE * (1 - remainingRatio.value))
const contextLine = computed(() => {
  const parts = [snapshot.value.projectName, snapshot.value.taskTitle].filter(Boolean)
  if (parts.length > 0) return parts.join(' · ')
  return snapshot.value.status === 'idle' ? '点击打开番茄钟' : '保持节奏'
})
const isRunning = computed(() => snapshot.value.status === 'running')
const toggleTitle = computed(() => (isRunning.value ? '暂停' : '开始 / 继续'))

function openMain(): void {
  void window.api.frond.pomodoro.focusMain()
}

function toggle(): void {
  void window.api.frond.pomodoro.runtimeCommand('toggle')
}

function skip(): void {
  void window.api.frond.pomodoro.runtimeCommand('skip')
}

function closeMini(): void {
  void window.api.frond.pomodoro.miniHide()
}

let unsubscribe: (() => void) | null = null
onMounted(async () => {
  try {
    snapshot.value = await window.api.frond.pomodoro.runtimeSnapshot()
  } catch {
    /* 使用默认快照 */
  }
  unsubscribe = window.api.frond.pomodoro.onMiniUpdate((next) => {
    snapshot.value = next
  })
})
onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = null
})
</script>

<template>
  <div class="mini-root" @click="openMain">
    <div class="mini-card">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-white/85">
          <span class="text-[13px] leading-none">{{ MODE_ICON[snapshot.mode] }}</span>
          <span class="truncate">{{ modeLabel }}</span>
          <span
            v-if="isRunning"
            class="inline-block size-1.5 shrink-0 rounded-full"
            :style="{ background: accent }"
          />
        </div>
        <button
          class="mini-icon-btn"
          type="button"
          aria-label="关闭迷你窗"
          title="关闭迷你窗"
          @click.stop="closeMini"
        >
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div class="mt-1.5 flex items-center gap-3">
        <div class="relative grid size-[66px] shrink-0 place-items-center">
          <svg class="absolute inset-0 -rotate-90" viewBox="0 0 66 66" aria-hidden="true">
            <circle
              cx="33"
              cy="33"
              :r="RING_RADIUS"
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              stroke-width="5"
            />
            <circle
              cx="33"
              cy="33"
              :r="RING_RADIUS"
              fill="none"
              :stroke="accent"
              stroke-width="5"
              stroke-linecap="round"
              :stroke-dasharray="RING_CIRCUMFERENCE"
              :stroke-dashoffset="dashOffset"
              class="transition-[stroke-dashoffset] duration-300 ease-linear"
            />
          </svg>
          <span class="text-[11px] font-medium text-white/75">{{ MODE_ICON[snapshot.mode] }}</span>
        </div>

        <div class="min-w-0 flex-1">
          <div
            class="font-mono text-[30px] font-semibold leading-none tracking-tight text-white tabular-nums"
          >
            {{ clockText }}
          </div>
          <div class="mt-1 truncate text-[11px] text-white/60" :title="contextLine">
            {{ contextLine }}
          </div>
          <div class="mt-2 flex items-center gap-1.5">
            <button
              class="mini-pill-btn"
              type="button"
              :title="toggleTitle"
              :aria-label="toggleTitle"
              @click.stop="toggle"
            >
              <svg v-if="isRunning" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <rect x="4" y="3" width="3" height="10" rx="1" fill="currentColor" />
                <rect x="9" y="3" width="3" height="10" rx="1" fill="currentColor" />
              </svg>
              <svg v-else viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path d="M5 3.5l7 4.5-7 4.5z" fill="currentColor" />
              </svg>
              <span>{{ isRunning ? '暂停' : '开始' }}</span>
            </button>
            <button
              class="mini-pill-btn"
              type="button"
              title="跳过当前阶段"
              aria-label="跳过当前阶段"
              @click.stop="skip"
            >
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path d="M3.5 3.5l6 4.5-6 4.5z" fill="currentColor" />
                <rect x="10.5" y="3.5" width="2" height="9" rx="1" fill="currentColor" />
              </svg>
              <span>跳过</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mini-root {
  width: 100%;
  height: 100%;
  padding: 6px;
  box-sizing: border-box;
  -webkit-app-region: drag;
  user-select: none;
  cursor: pointer;
}

.mini-card {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border-radius: 16px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
  color: rgb(255 255 255);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.mini-icon-btn {
  -webkit-app-region: no-drag;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
}

.mini-icon-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: rgb(255 255 255);
}

.mini-pill-btn {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.9);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.mini-pill-btn:hover {
  background: rgba(255, 255, 255, 0.18);
}
</style>
