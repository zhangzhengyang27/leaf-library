<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import {
  TOOL_CATEGORIES,
  type ToolCategoryId,
  type ToolDefinition,
  type ToolId
} from '../toolCatalog'
import type { ToolGroup } from '../useToolsPage'
import ToolNavRow from './ToolNavRow.vue'

const props = defineProps<{
  query: string
  category: ToolCategoryId | 'all'
  groups: ToolGroup[]
  activeToolId: ToolId
  favoriteIds: ToolId[]
  favoriteTools: ToolDefinition[]
  recentTools: ToolDefinition[]
}>()

const emit = defineEmits<{
  'update:query': [value: string]
  'update:category': [value: ToolCategoryId | 'all']
  select: [id: ToolId]
  'toggle-favorite': [id: ToolId]
  'open-settings': []
}>()

const searchText = computed({
  get: () => props.query,
  set: (value: string) => emit('update:query', value)
})

const favoriteSet = computed(() => new Set(props.favoriteIds))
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

      <section v-if="favoriteTools.length > 0" class="mb-2" data-section="favorites">
        <h2
          class="px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-fg-muted"
          aria-label="收藏"
        >
          收藏
        </h2>
        <ToolNavRow
          v-for="tool in favoriteTools"
          :key="`fav-${tool.id}`"
          :tool="tool"
          :active="activeToolId === tool.id"
          :favorite="true"
          @select="emit('select', $event)"
          @toggle-favorite="emit('toggle-favorite', $event)"
        />
      </section>

      <section v-if="recentTools.length > 0" class="mb-2" data-section="recent">
        <h2
          class="px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-fg-muted"
          aria-label="最近使用"
        >
          最近使用
        </h2>
        <ToolNavRow
          v-for="tool in recentTools"
          :key="`recent-${tool.id}`"
          :tool="tool"
          :active="activeToolId === tool.id"
          :favorite="favoriteSet.has(tool.id)"
          @select="emit('select', $event)"
          @toggle-favorite="emit('toggle-favorite', $event)"
        />
      </section>

      <section v-for="group in groups" :key="group.id" class="mb-2">
        <h2
          class="px-2 pb-1 pt-2 text-[10px] font-semibold tracking-wider text-fg-muted"
          :aria-label="group.label"
        >
          {{ group.label }}
        </h2>
        <ToolNavRow
          v-for="tool in group.tools"
          :key="tool.id"
          :tool="tool"
          :active="activeToolId === tool.id"
          :favorite="favoriteSet.has(tool.id)"
          @select="emit('select', $event)"
          @toggle-favorite="emit('toggle-favorite', $event)"
        />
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
