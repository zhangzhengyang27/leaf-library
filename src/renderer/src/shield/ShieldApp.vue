<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ShieldHitInfo } from '@shared/frond/focusShield'

const info = ref<ShieldHitInfo | null>(null)

const isWebsite = computed(() => info.value?.kind === 'website')
const kindLabel = computed(() => (isWebsite.value ? '网站' : '应用'))
const title = computed(() =>
  info.value ? `「${info.value.pattern}」在专注屏蔽清单中` : '专注护盾已开启'
)
const description = computed(() => {
  if (!info.value) return '保持节奏，完成当前这一轮番茄钟'
  if (isWebsite.value) {
    return `${info.value.appName} 正在访问 ${info.value.url ?? info.value.pattern}`
  }
  return `当前前台应用：${info.value.appName}`
})
const hint = computed(() =>
  isWebsite.value
    ? '关闭该页面或切换到其他网站后，遮罩会自动消失。'
    : '切换到未被屏蔽的应用后，遮罩会自动消失。'
)

function allowTemporarily(): void {
  void window.api.frond.shield.temporaryAllow()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    allowTemporarily()
  }
}

let unsubscribe: (() => void) | null = null
onMounted(async () => {
  try {
    info.value = await window.api.frond.shield.currentInfo()
  } catch {
    /* 无命中信息时展示通用文案 */
  }
  unsubscribe = window.api.frond.shield.onInfo((next) => {
    info.value = next
  })
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  unsubscribe?.()
  unsubscribe = null
})
</script>

<template>
  <div
    class="flex h-screen w-screen flex-col items-center justify-center gap-5 bg-slate-950/95 px-6 text-center text-white"
  >
    <div
      class="grid size-16 place-items-center rounded-2xl border border-white/10 bg-white/5 text-3xl"
      aria-hidden="true"
    >
      🛡️
    </div>
    <div class="space-y-2">
      <div class="text-xs font-medium uppercase tracking-[0.2em] text-rose-300">专注护盾</div>
      <h1 class="text-3xl font-semibold tracking-wide sm:text-4xl">{{ title }}</h1>
      <p class="text-sm text-white/75">{{ description }}</p>
      <p v-if="info" class="text-xs text-white/45">命中{{ kindLabel }}：{{ info.pattern }}</p>
    </div>
    <p class="max-w-md text-xs leading-relaxed text-white/50">{{ hint }}</p>
    <button
      class="mt-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-white/90"
      type="button"
      @click="allowTemporarily"
    >
      放行 60 秒（Esc）
    </button>
    <p class="text-[11px] text-white/35">
      放行后 60 秒内不再拦截；如需停止专注，请在番茄钟中结束本轮
    </p>
  </div>
</template>
