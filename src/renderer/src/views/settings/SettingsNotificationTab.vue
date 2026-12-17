<script setup lang="ts">
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import USwitch from '@components/ui/USwitch.vue'
import AppIcon from '@components/AppIcon.vue'
const props = defineProps<{ ctx: SettingsCtx }>()
const { notifyMaster, setNotifyMaster, notifyProcessing, setNotify, notifyUpdate } = toRefs(
  props.ctx
)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">弹出通知</h3>
      <USwitch
        size="sm"
        :model-value="notifyMaster"
        aria-label="启用弹出通知"
        @update:model-value="setNotifyMaster"
      />
    </div>
    <div
      class="mt-3 flex flex-col gap-2.5"
      :class="notifyMaster ? '' : 'opacity-40'"
      :inert="!notifyMaster"
    >
      <button
        type="button"
        role="checkbox"
        :aria-checked="notifyProcessing"
        class="flex items-center gap-2 text-left text-xs text-fg-primary"
        @click="setNotify('processing', !notifyProcessing)"
      >
        <span
          class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
          :class="notifyProcessing ? 'border-brand-500 bg-brand-500' : 'border-line-strong'"
        >
          <AppIcon v-if="notifyProcessing" icon="ic-check" :size="9" class="text-white" />
        </span>
        素材处理完成时，弹出通知
      </button>
      <button
        type="button"
        role="checkbox"
        :aria-checked="notifyUpdate"
        class="flex items-center gap-2 text-left text-xs text-fg-primary"
        @click="setNotify('update', !notifyUpdate)"
      >
        <span
          class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
          :class="notifyUpdate ? 'border-brand-500 bg-brand-500' : 'border-line-strong'"
        >
          <AppIcon v-if="notifyUpdate" icon="ic-check" :size="9" class="text-white" />
        </span>
        应用更新可用时，弹出通知
      </button>
    </div>
  </section>
</template>
