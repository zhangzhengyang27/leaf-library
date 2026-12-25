<template>
  <div class="flex h-screen flex-col overflow-hidden bg-[#0a0a0c] text-white">
    <header
      class="flex shrink-0 items-center justify-between border-b border-white/10 px-6 py-2 text-xs text-white/60"
    >
      <span class="flex items-center gap-2">
        <span class="size-2 animate-pulse rounded-full bg-emerald-400" />
        演示者视图 · 第二屏
      </span>
      <span class="tabular-nums">{{ progress }} · 已讲 {{ elapsedText }}</span>
    </header>

    <main class="flex min-h-0 flex-1 items-center justify-center p-4">
      <img
        v-if="state?.imageUrl"
        :src="state.imageUrl"
        :alt="state.title"
        class="max-h-full max-w-full object-contain shadow-2xl"
      />
      <div v-else class="text-center text-sm text-white/40">
        等待主窗口推送当前素材…
        <div class="mt-2 text-xs">在主窗口按「演示者视图」后，这一屏会跟随翻页。</div>
      </div>
    </main>

    <footer class="shrink-0 border-t border-white/10 px-6 py-4">
      <div class="flex items-end justify-between gap-6">
        <div class="min-w-0">
          <div class="truncate text-lg font-medium">{{ state?.title || '未命名素材' }}</div>
          <div class="mt-1 truncate text-xs text-white/45">
            {{ state?.nextTitle ? `下一张：${state.nextTitle}` : '已是最后一张' }}
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <NButton class="pv-btn" title="上一张（←）" @click="send('prev')">←</NButton>
          <NButton
            class="pv-btn w-16"
            :title="state?.playing ? '暂停（空格）' : '播放（空格）'"
            @click="send('toggle')"
          >
            {{ state?.playing ? '暂停' : '播放' }}
          </NButton>
          <NButton class="pv-btn" title="下一张（→）" @click="send('next')">→</NButton>
          <NButton
            class="pv-btn ml-2 text-white/60"
            title="退出演示者视图（Esc）"
            @click="send('close')"
          >
            退出
          </NButton>
        </div>
      </div>
      <div class="mt-3 h-0.5 w-full overflow-hidden rounded bg-white/10">
        <div class="h-full bg-emerald-400/80 transition-all" :style="{ width: progressPercent }" />
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  presenterProgressText,
  type PresenterCommand,
  type PresenterState
} from '@shared/presenter'

const state = ref<PresenterState | null>(null)
const startedAt = ref(Date.now())
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | null = null
let offState: (() => void) | null = null
let offClosed: (() => void) | null = null

const progress = computed(() => presenterProgressText(state.value ?? { index: 0, total: 0 }))
const progressPercent = computed(() => {
  const s = state.value
  if (!s || s.total <= 0) return '0%'
  return `${Math.round(((s.index + 1) / s.total) * 100)}%`
})
const elapsedText = computed(() => {
  const sec = Math.max(0, Math.floor((now.value - startedAt.value) / 1000))
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
})

function send(cmd: PresenterCommand): void {
  window.api.presenter.command(cmd)
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'ArrowLeft') send('prev')
  else if (e.key === 'ArrowRight') send('next')
  else if (e.key === ' ') {
    e.preventDefault()
    send('toggle')
  } else if (e.key === 'Escape') send('close')
}

onMounted(async () => {
  state.value = await window.api.presenter.getState()
  if (state.value) startedAt.value = state.value.updatedAt || Date.now()
  offState = window.api.presenter.onState((next) => {
    state.value = next
    // 计时从本次演示打开时开始，不能被翻页/播放态的状态推送重置
    if (startedAt.value === null) startedAt.value = next.updatedAt || Date.now()
  })
  offClosed = window.api.presenter.onClosed(() => {
    state.value = null
  })
  window.addEventListener('keydown', onKey)
  tick = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  offState?.()
  offClosed?.()
  window.removeEventListener('keydown', onKey)
  if (tick) clearInterval(tick)
})
</script>

<style scoped>
.pv-btn {
  @apply flex h-9 min-w-9 items-center justify-center rounded-md border border-white/15 bg-white/5 px-3 text-xs text-white/80 transition-colors hover:bg-white/15;
}
</style>
