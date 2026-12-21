<script setup lang="ts">
import { NInput, NButton } from 'naive-ui'
/**
 * 偏好设置左侧导航（最近使用 + 分组页签 + 搜索空态）。
 */
import { computed } from 'vue'
import AppIcon from '@components/AppIcon.vue'

export interface SettingsNavItem {
  id: string
  label: string
  icon?: string | null
  glyph?: string | null
}
export interface SettingsNavSection {
  id: string
  label: string
  items: SettingsNavItem[]
}

export interface SettingsNavItemResult {
  id: string
  title: string
  tab: string
  tabLabel: string
  anchor?: string
  keywords: string[]
}

const props = defineProps<{
  navQuery: string
  recentNav: SettingsNavItem[]
  navSections: SettingsNavSection[]
  activeTab: string
  filteredNav: SettingsNavItem[]
  itemResults: SettingsNavItemResult[]
}>()
const emit = defineEmits<{
  'update:navQuery': [value: string]
  gotoTab: [id: string]
  gotoItem: [item: SettingsNavItemResult]
}>()
const navQueryModel = computed({
  get: () => props.navQuery,
  set: (v: string) => emit('update:navQuery', v)
})
</script>

<template>
  <!-- ── 左侧导航 ── -->
  <aside class="flex w-[180px] shrink-0 flex-col bg-surface-0">
    <h1 class="px-4 pt-4 text-sm font-semibold text-fg-primary">偏好设置</h1>
    <div class="px-3 pb-2 pt-3">
      <div class="relative">
        <AppIcon
          icon="ic_search"
          :size="12"
          class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
        />
        <NInput
          v-model:value="navQueryModel"
          placeholder="搜索…"
          class="h-7 w-full rounded-md border border-line-subtle bg-surface-1 pl-7 pr-2 text-xs text-fg-primary"
        />
      </div>
    </div>
    <nav class="app-scroll flex-1 overflow-y-auto px-2 pb-3">
      <!-- A-02：最近使用（搜索时隐藏，避免和结果抢位置） -->
      <template v-if="!navQuery.trim() && recentNav.length > 0">
        <p class="px-2 pb-1 pt-1 text-3xs font-medium uppercase tracking-wide text-fg-muted">
          最近使用
        </p>
        <NButton
          quaternary
          v-for="n in recentNav"
          :key="`recent-${n.id}`"
          class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
          :class="
            activeTab === n.id
              ? 'bg-surface-active text-fg-primary'
              : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
          "
          @click="emit('gotoTab', n.id)"
        >
          <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
            n.glyph
          }}</span>
          <AppIcon
            v-else-if="n.icon"
            :icon="n.icon"
            :size="15"
            class="shrink-0 text-fg-secondary"
          />
          <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
        </NButton>
      </template>

      <template v-for="g in navSections" :key="g.id">
        <p class="px-2 pb-1 pt-2 text-3xs font-medium uppercase tracking-wide text-fg-muted">
          {{ g.label }}
        </p>
        <NButton
          quaternary
          v-for="n in g.items"
          :key="n.id"
          class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
          :class="
            activeTab === n.id
              ? 'bg-surface-active text-fg-primary'
              : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
          "
          @click="emit('gotoTab', n.id)"
        >
          <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
            n.glyph
          }}</span>
          <AppIcon
            v-else-if="n.icon"
            :icon="n.icon"
            :size="15"
            class="shrink-0 text-fg-secondary"
          />
          <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
        </NButton>
      </template>
      <template v-if="navQuery.trim() && itemResults.length > 0">
        <p class="px-2 pb-1 pt-2 text-3xs font-medium uppercase tracking-wide text-fg-muted">
          设置项 · {{ itemResults.length }}
        </p>
        <NButton
          quaternary
          v-for="item in itemResults"
          :key="`item-${item.id}`"
          class="flex w-full items-start gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast text-fg-secondary hover:bg-surface-hover hover:text-fg-primary"
          :title="`${item.tabLabel} › ${item.title}`"
          @click="emit('gotoItem', item)"
        >
          <AppIcon icon="ic_search" :size="12" class="mt-0.5 shrink-0 text-fg-muted" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-fg-primary">{{ item.title }}</span>
            <span class="block truncate text-3xs text-fg-muted">{{ item.tabLabel }}</span>
          </span>
        </NButton>
      </template>

      <p
        v-if="filteredNav.length === 0 && itemResults.length === 0"
        class="px-2 py-1 text-2xs text-fg-muted"
      >
        无匹配的页签
      </p>
    </nav>
  </aside>
</template>
