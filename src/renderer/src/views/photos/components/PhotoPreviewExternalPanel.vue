<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <!-- E-22：外部 AI 编辑器入口；工具没装只提示，不假装成功 -->
  <div
    v-if="ctx.externalOpen"
    class="absolute right-5 top-16 z-30 w-72 rounded-lg border border-white/15 bg-neutral-900/95 p-3 text-left shadow-xl"
  >
    <div class="mb-2 flex items-center justify-between">
      <span class="text-xs font-medium text-white">AI 编辑（外部工具）</span>
      <NButton class="text-[11px] text-gray-400 hover:text-white" @click="ctx.externalOpen = false">
        关闭
      </NButton>
    </div>
    <p class="mb-2 text-[11px] leading-4 text-gray-400">
      产物作为新素材入库并打「AI编辑」标签，原图保留。
    </p>
    <NButton
      v-for="ed in ctx.externalEditors"
      :key="ed.id"
      class="mb-1.5 w-full rounded border border-white/10 px-2 py-1.5 text-left text-[11px] text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
      :disabled="!ed.available || ctx.externalBusy"
      :title="ed.hint"
      @click="ctx.runExternal(ed.id)"
    >
      <span class="font-medium">{{ ed.name }}</span>
      <span v-if="!ed.available" class="ml-1 text-amber-400">未安装</span>
      <span v-else-if="ctx.externalBusyId === ed.id" class="ml-1 text-sky-400">处理中…</span>
    </NButton>
    <p v-if="ctx.externalMsg" class="mt-1 text-[11px] leading-4 text-amber-300">
      {{ ctx.externalMsg }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui'
import type { PhotoPreviewCtx } from './usePhotoPreview'

defineProps<{ ctx: PhotoPreviewCtx }>()
</script>
