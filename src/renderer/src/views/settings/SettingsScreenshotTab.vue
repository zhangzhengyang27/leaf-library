<script setup lang="ts">
import { NButton, NSwitch, NSlider, NSelect } from 'naive-ui'
import { vSliderAria } from '@composables/naiveA11y'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
const props = defineProps<{ ctx: SettingsCtx }>()
const { screenshotSettings, patchScreenshot, onPickScreenshotDir } = toRefs(props.ctx)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">截图选项</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">截图快捷键</span>
      <div class="flex items-center gap-2">
        <NSwitch
          :value="screenshotSettings?.shortcutEnabled ?? true"
          @update:value="(v: boolean) => patchScreenshot({ shortcutEnabled: v })"
        />
        <span class="text-[11px] text-fg-tertiary">⌘⇧A 全局唤起截图</span>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">输出格式</span>
      <NSelect
        :value="screenshotSettings?.format ?? 'png'"
        size="small"
        :options="[
          { label: 'PNG（无损）', value: 'png' },
          { label: 'JPG（体积小）', value: 'jpg' }
        ]"
        class="w-36"
        @update:value="(v: 'png' | 'jpg') => patchScreenshot({ format: v })"
      />
    </div>
    <div
      v-if="screenshotSettings?.format === 'jpg'"
      class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5"
    >
      <span class="text-xs text-fg-secondary">质量</span>
      <NSlider
        v-slider-aria="'截图质量'"
        :min="1"
        :max="100"
        :value="screenshotSettings?.quality ?? 90"
        class="w-40"
        @update:value="(v: number) => patchScreenshot({ quality: v })"
      />
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">保存路径</span>
      <div class="flex min-w-0 items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-xs text-fg-primary">
          {{ screenshotSettings?.saveDir || '当前资源库/screenshots' }}
        </span>
        <NButton size="small" @click="onPickScreenshotDir">选择…</NButton>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">自动标签</span>
      <div class="flex items-center gap-2">
        <NSwitch
          :value="screenshotSettings?.autoTag ?? true"
          @update:value="(v: boolean) => patchScreenshot({ autoTag: v })"
        />
        <span class="text-[11px] text-fg-tertiary">入库时自动添加「截图」标签</span>
      </div>
    </div>
  </section>
</template>
