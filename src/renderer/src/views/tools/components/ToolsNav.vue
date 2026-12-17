<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import { TOOL_CATEGORIES, type ToolCategoryId, type ToolId } from '../toolCatalog'
import type { ToolGroup } from '../useToolsPage'

const props = defineProps<{
  query: string
  category: ToolCategoryId | 'all'
  groups: ToolGroup[]
  activeToolId: ToolId
}>()

const emit = defineEmits<{
  'update:query': [value: string]
  'update:category': [value: ToolCategoryId | 'all']
  select: [id: ToolId]
  'open-settings': []
}>()

const searchText = computed({
  get: () => props.query,
  set: (value: string) => emit('update:query', value)
})
</script>

<template>
  <aside
    class="flex h-full w-[220px] shrink-0 flex-col border-r border-line-subtle bg-surface-1"
    aria-label="工具箱导航"
  >
    <div class="shrink-0 border-b border-line-subtle px-3 py-3">
      <div class="relative">
        <AppIcon
          icon="ic_search"
          :size="13"
          class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
        />
        <input
          v-model="searchText"
          type="search"
          placeholder="搜索工具…"
          aria-label="搜索工具"
          class="h-8 w-full rounded-md border border-line-default bg-surface-0 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:border-brand-500 focus:outline-none"
        />
      </div>
      <div class="mt-2 flex flex-wrap gap-1">
        <button
          type="button"
          class="rounded-md px-2 py-1 text-[11px] transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
          :class="
            category === 'all'
              ? 'bg-brand-500/10 font-medium text-brand-600'
              : 'text-fg-secondary hover:bg-surface-hover'
          "
          :aria-pressed="category === 'all'"
          @click="emit('update:category', 'all')"
        >
          全部
        </button>
        <button
          v-for="cat in TOOL_CATEGORIES"
          :key="cat.id"
          type="button"
          class="rounded-md px-2 py-1 text-[11px] transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
          :class="
            category === cat.id
              ? 'bg-brand-500/10 font-medium text-brand-600'
              : 'text-fg-secondary hover:bg-surface-hover'
          "
          :aria-pressed="category === cat.id"
          :title="cat.description"
          @click="emit('update:category', cat.id)"
        >
          {{ cat.label }}
        </button>
      </div>
    </div>

    <nav class="app-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
      <p v-if="groups.length === 0" class="px-2 py-8 text-center text-xs text-fg-muted">
        没有匹配的工具，试试换个关键词。
      </p>
      <section v-for="group in groups" :key="group.id" class="mb-2">
        <h2
          class="px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-fg-muted"
          :aria-label="group.label"
        >
          {{ group.label }}
        </h2>
        <button
          v-for="tool in group.tools"
          :key="tool.id"
          type="button"
          class="mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus-visible:shadow-ring-focus focus-visible:outline-none"
          :class="
            activeToolId === tool.id
              ? 'bg-surface-3 font-medium text-fg-primary'
              : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
          "
          :aria-current="activeToolId === tool.id ? 'page' : undefined"
          :title="tool.description"
          @click="emit('select', tool.id)"
        >
          <AppIcon :icon="tool.icon" :size="14" class="shrink-0" />
          <span class="min-w-0 flex-1 truncate">{{ tool.name }}</span>
        </button>
      </section>
    </nav>

    <div class="shrink-0 border-t border-line-subtle p-2">
      <button
        type="button"
        class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg-primary focus-visible:shadow-ring-focus focus-visible:outline-none"
        @click="emit('open-settings')"
      >
        <AppIcon icon="ic-settings" :size="14" class="shrink-0" />
        <span class="truncate">完整偏好设置</span>
      </button>
    </div>
  </aside>
</template>
