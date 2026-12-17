<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import USwitch from '@components/ui/USwitch.vue'
import UButton from '@components/ui/UButton.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const { screenshotSettings, patchScreenshot, onPickScreenshotDir } = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">截图选项</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">截图快捷键</span>
      <div class="flex items-center gap-2">
        <USwitch
          :model-value="screenshotSettings?.shortcutEnabled ?? true"
          @update:model-value="(v: boolean) => patchScreenshot({ shortcutEnabled: v })"
        />
        <span class="text-[11px] text-fg-tertiary">⌘⇧A 全局唤起截图</span>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">输出格式</span>
      <select
        class="h-7 w-36 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary"
        :value="screenshotSettings?.format ?? 'png'"
        @change="
          patchScreenshot({
            format: ($event.target as HTMLSelectElement).value as 'png' | 'jpg'
          })
        "
      >
        <option value="png">PNG（无损）</option>
        <option value="jpg">JPG（体积小）</option>
      </select>
    </div>
    <div
      v-if="screenshotSettings?.format === 'jpg'"
      class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5"
    >
      <span class="text-xs text-fg-secondary">质量</span>
      <input
        type="range"
        min="1"
        max="100"
        :value="screenshotSettings?.quality ?? 90"
        class="w-40"
        @change="patchScreenshot({ quality: Number(($event.target as HTMLInputElement).value) })"
      />
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">保存路径</span>
      <div class="flex min-w-0 items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-xs text-fg-primary">
          {{ screenshotSettings?.saveDir || '当前资源库/screenshots' }}
        </span>
        <UButton size="sm" variant="secondary" @click="onPickScreenshotDir">选择…</UButton>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">自动标签</span>
      <div class="flex items-center gap-2">
        <USwitch
          :model-value="screenshotSettings?.autoTag ?? true"
          @update:model-value="(v: boolean) => patchScreenshot({ autoTag: v })"
        />
        <span class="text-[11px] text-fg-tertiary">入库时自动添加「截图」标签</span>
      </div>
    </div>
  </section>
</template>
