<script setup lang="ts">
import { NButton } from 'naive-ui'
import AppIcon from '@components/AppIcon.vue'
import type { ToolDefinition, ToolId } from '../toolCatalog'

const props = defineProps<{
  tool: ToolDefinition
  active: boolean
  favorite: boolean
}>()

const emit = defineEmits<{
  select: [id: ToolId]
  'toggle-favorite': [id: ToolId]
}>()
</script>

<template>
  <div class="group relative mb-0.5 flex items-center">
    <NButton
      quaternary
      class="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pl-2 pr-7 text-left text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
      :class="
        active
          ? 'bg-surface-3 font-medium text-fg-primary'
          : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
      "
      :aria-current="active ? 'page' : undefined"
      :title="tool.description"
      :data-tool-id="tool.id"
      @click="emit('select', tool.id)"
    >
      <AppIcon :icon="tool.icon" :size="14" class="shrink-0" />
      <span class="min-w-0 flex-1 truncate">{{ tool.name }}</span>
    </NButton>
    <NButton
      quaternary
      class="absolute right-1 flex size-6 items-center justify-center rounded transition-opacity focus-visible:shadow-ring-focus focus-visible:outline-none"
      :class="
        props.favorite
          ? 'text-amber-500'
          : 'text-fg-muted opacity-0 hover:text-fg-primary group-hover:opacity-100 focus-visible:opacity-100'
      "
      :aria-label="props.favorite ? `取消收藏 ${props.tool.name}` : `收藏 ${props.tool.name}`"
      :aria-pressed="props.favorite"
      :title="props.favorite ? '取消收藏' : '收藏'"
      @click.stop="emit('toggle-favorite', props.tool.id)"
    >
      <AppIcon icon="ic-tag-manager-starred" :size="12" />
    </NButton>
  </div>
</template>
