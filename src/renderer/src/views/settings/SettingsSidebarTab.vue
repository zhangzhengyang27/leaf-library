<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import AppIcon from '@components/AppIcon.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const { sidebarRows, isSidebarVisible, setSidebarVisible, sidebarRows2 } = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">在侧栏显示的文件：</h3>
    <div class="grid grid-cols-3 gap-x-6 gap-y-2.5">
      <!-- 全部固定显示（Eagle 同款灰置项） -->
      <span
        class="flex cursor-not-allowed items-center gap-2 text-xs text-fg-muted"
        title="「全部」固定显示，不可隐藏"
      >
        <span
          class="flex size-3.5 items-center justify-center rounded-[3px] border border-line-strong bg-surface-hover opacity-50"
        >
          <AppIcon icon="ic-check" :size="9" class="text-fg-secondary" />
        </span>
        全部
      </span>
      <button
        v-for="row in sidebarRows"
        :key="row.key"
        type="button"
        role="checkbox"
        :aria-checked="isSidebarVisible(row.key)"
        class="flex items-center gap-2 text-left text-xs text-fg-primary"
        @click="setSidebarVisible(row.key, !isSidebarVisible(row.key))"
      >
        <span
          class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
          :class="
            isSidebarVisible(row.key) ? 'border-brand-500 bg-brand-500' : 'border-line-strong'
          "
        >
          <AppIcon v-if="isSidebarVisible(row.key)" icon="ic-check" :size="9" class="text-white" />
        </span>
        {{ row.label }}
      </button>
    </div>
    <div class="my-3 border-t border-line-subtle" />
    <div class="grid grid-cols-3 gap-x-6 gap-y-2.5">
      <button
        v-for="row in sidebarRows2"
        :key="row.key"
        type="button"
        role="checkbox"
        :aria-checked="isSidebarVisible(row.key)"
        class="flex items-center gap-2 text-left text-xs text-fg-primary"
        @click="setSidebarVisible(row.key, !isSidebarVisible(row.key))"
      >
        <span
          class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
          :class="
            isSidebarVisible(row.key) ? 'border-brand-500 bg-brand-500' : 'border-line-strong'
          "
        >
          <AppIcon v-if="isSidebarVisible(row.key)" icon="ic-check" :size="9" class="text-white" />
        </span>
        {{ row.label }}
      </button>
    </div>
  </section>
</template>
