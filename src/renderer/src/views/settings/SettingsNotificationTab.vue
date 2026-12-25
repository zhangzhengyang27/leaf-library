<script setup lang="ts">
import { NSwitch, NButton } from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import AppIcon from '@components/AppIcon.vue'
import {
  NOTIFICATION_SOUND_OPTIONS,
  notificationSoundEvents,
  notificationSoundMaster,
  playNotificationSound,
  setNotificationSoundEvent,
  setNotificationSoundMaster
} from '@renderer/composables/useNotificationSounds'
const props = defineProps<{ ctx: SettingsCtx }>()
const { notifyMaster, setNotifyMaster, notifyProcessing, setNotify, notifyUpdate } = toRefs(
  props.ctx
)
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">弹出通知</h3>
      <NSwitch
        size="small"
        :value="notifyMaster"
        aria-label="启用弹出通知"
        @update:value="setNotifyMaster"
      />
    </div>
    <div
      class="mt-3 flex flex-col gap-2.5"
      :class="notifyMaster ? '' : 'opacity-40'"
      :inert="!notifyMaster"
    >
      <NButton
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
      </NButton>
      <NButton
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
      </NButton>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-medium text-fg-primary">通知音效</h3>
      <NSwitch
        size="small"
        :value="notificationSoundMaster"
        aria-label="启用通知音效"
        @update:value="setNotificationSoundMaster"
      />
    </div>
    <p class="mt-2 text-2xs leading-5 text-fg-tertiary">
      在指定操作完成时播放简短提示音（使用内置合成音效，不依赖系统声音文件）；可逐个操作开启或关闭。
    </p>
    <div
      class="mt-3 flex flex-col gap-2.5"
      :class="notificationSoundMaster ? '' : 'opacity-40'"
      :inert="!notificationSoundMaster"
    >
      <div
        v-for="opt in NOTIFICATION_SOUND_OPTIONS"
        :key="opt.id"
        class="flex items-center justify-between gap-3"
      >
        <NButton
          role="checkbox"
          :aria-checked="notificationSoundEvents[opt.id]"
          class="flex items-center gap-2 text-left text-xs text-fg-primary"
          @click="setNotificationSoundEvent(opt.id, !notificationSoundEvents[opt.id])"
        >
          <span
            class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
            :class="
              notificationSoundEvents[opt.id]
                ? 'border-brand-500 bg-brand-500'
                : 'border-line-strong'
            "
          >
            <AppIcon
              v-if="notificationSoundEvents[opt.id]"
              icon="ic-check"
              :size="9"
              class="text-white"
            />
          </span>
          {{ opt.label }}
        </NButton>
        <NButton
          size="tiny"
          quaternary
          :aria-label="`试听：${opt.label}`"
          @click.stop="playNotificationSound(opt.id)"
        >
          试听
        </NButton>
      </div>
    </div>
  </section>
</template>
