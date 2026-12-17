<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { PLUGIN_CATEGORY_LABELS } from '@renderer/types/plugin'
import UBadge from '@components/ui/UBadge.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const { plugins } = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center gap-2">
      <h3 class="text-xs font-medium text-fg-primary">已安装插件</h3>
      <UBadge variant="brand">{{ plugins.length }}</UBadge>
    </div>
    <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
      插件在隔离沙箱中运行；管理面板见工具栏 ⚡ 入口（可添加自定义插件目录）。
    </p>
    <div v-if="plugins.length > 0" class="mt-3 flex flex-col gap-1">
      <div
        v-for="p in plugins"
        :key="p.id"
        class="flex items-center gap-2 rounded-md bg-surface-0 px-3 py-1.5 text-xs"
      >
        <span class="min-w-0 flex-1 truncate text-fg-primary" :title="p.id">
          {{ p.name }}
        </span>
        <span class="shrink-0 text-[10px] text-fg-muted">v{{ p.version }}</span>
        <span class="shrink-0 text-[10px] text-fg-tertiary">
          {{ PLUGIN_CATEGORY_LABELS[p.category] ?? p.category }}
        </span>
      </div>
    </div>
    <p v-else class="mt-3 text-[11px] text-fg-tertiary">
      暂无插件。将插件目录放入 <code>userData/plugins/</code> 后刷新。
    </p>
  </section>
</template>
