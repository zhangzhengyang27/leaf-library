<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'

function exit(): void {
  void window.api.frond.shield.hide()
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    exit()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    class="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-black/92 text-white"
  >
    <div class="text-5xl font-semibold tracking-wide">专注中</div>
    <p class="text-sm text-white/70">保持节奏，完成当前这一轮番茄钟</p>
    <p class="text-xs text-white/45">完整护盾策略将在 Phase 3 接入（当前为占位页）</p>
    <button
      class="mt-4 rounded-full border border-white/25 px-5 py-2 text-sm font-medium text-white/90 hover:bg-white/10"
      @click="exit"
    >
      结束专注（Esc）
    </button>
  </div>
</template>
