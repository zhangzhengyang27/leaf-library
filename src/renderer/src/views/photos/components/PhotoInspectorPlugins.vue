<template>
  <!-- 阶段 5.1：检查器插件区块（沙箱 iframe） -->
  <div
    v-if="inspectorPlugins.length > 0"
    class="mt-3 flex flex-col gap-2"
    :style="orderStyle"
    @dragover.prevent
    @drop.prevent="onDrop"
  >
    <div class="flex items-center gap-1">
      <span
        class="inspector-drag"
        draggable="true"
        title="拖动调整区块顺序"
        aria-label="拖动调整插件区块顺序"
        @dragstart="(e: DragEvent) => onDragStart(e)"
        @dragend="onDragEnd"
        >⠿</span
      >
      <p class="text-[11px] font-medium text-fg-secondary">插件</p>
    </div>
    <PluginSandbox v-for="p in inspectorPlugins" :key="p.id" :plugin="p" :payload="pluginPayload" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import PluginSandbox from '@components/plugins/PluginSandbox.vue'
import type { InstalledPlugin } from '@renderer/types/plugin'

const props = defineProps<{
  inspectorPlugins: InstalledPlugin[]
  pluginPayload: Record<string, unknown> | null
  orderStyle: Record<string, number>
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onDrop: () => void
}>()
const inspectorPlugins = computed(() => props.inspectorPlugins)
const pluginPayload = computed(() => props.pluginPayload)
const orderStyle = computed(() => props.orderStyle)
const { onDragStart, onDragEnd, onDrop } = props
</script>
