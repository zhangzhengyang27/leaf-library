<script setup lang="ts">
import { NButton } from 'naive-ui'
import { toRefs } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { setHoverEnlargeEnabled, useHoverEnlarge } from '../photos/composables/useHoverEnlarge'

const props = defineProps<{ ctx: SettingsCtx }>()
const { dblClickAction, setDblClickAction } = toRefs(props.ctx)
const { enabled: hoverEnlargeEnabled } = useHoverEnlarge()
</script>

<template>
  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">鼠标</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">双击文件</span>
      <div class="flex items-center gap-10">
        <NButton
          role="radio"
          :aria-checked="dblClickAction === 'preview'"
          class="flex items-center gap-1.5 text-xs text-fg-primary"
          @click="setDblClickAction('preview')"
        >
          <span
            class="flex size-3.5 items-center justify-center rounded-full border"
            :class="dblClickAction === 'preview' ? 'border-brand-500' : 'border-line-strong'"
          >
            <span
              class="size-1.5 rounded-full"
              :class="dblClickAction === 'preview' ? 'bg-brand-500' : ''"
            />
          </span>
          预览
        </NButton>
        <NButton
          role="radio"
          :aria-checked="dblClickAction === 'system'"
          class="flex items-center gap-1.5 text-xs text-fg-primary"
          title="用系统默认应用打开文件"
          @click="setDblClickAction('system')"
        >
          <span
            class="flex size-3.5 items-center justify-center rounded-full border"
            :class="dblClickAction === 'system' ? 'border-brand-500' : 'border-line-strong'"
          >
            <span
              class="size-1.5 rounded-full"
              :class="dblClickAction === 'system' ? 'bg-brand-500' : ''"
            />
          </span>
          在默认应用打开
        </NButton>
      </div>
    </div>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">悬停放大</span>
      <div class="flex flex-wrap items-center gap-x-10 gap-y-1">
        <NButton
          role="radio"
          aria-label="悬停放大：开启"
          :aria-checked="hoverEnlargeEnabled"
          class="flex items-center gap-1.5 text-xs text-fg-primary"
          @click="setHoverEnlargeEnabled(true)"
        >
          <span
            class="flex size-3.5 items-center justify-center rounded-full border"
            :class="hoverEnlargeEnabled ? 'border-brand-500' : 'border-line-strong'"
          >
            <span
              class="size-1.5 rounded-full"
              :class="hoverEnlargeEnabled ? 'bg-brand-500' : ''"
            />
          </span>
          开启
        </NButton>
        <NButton
          role="radio"
          aria-label="悬停放大：关闭"
          :aria-checked="!hoverEnlargeEnabled"
          class="flex items-center gap-1.5 text-xs text-fg-primary"
          @click="setHoverEnlargeEnabled(false)"
        >
          <span
            class="flex size-3.5 items-center justify-center rounded-full border"
            :class="!hoverEnlargeEnabled ? 'border-brand-500' : 'border-line-strong'"
          >
            <span
              class="size-1.5 rounded-full"
              :class="!hoverEnlargeEnabled ? 'bg-brand-500' : ''"
            />
          </span>
          关闭
        </NButton>
        <span class="text-2xs text-fg-tertiary">
          鼠标停在缩略图右下角放大镜自动放大；按住 Z 悬停卡片亦可
        </span>
      </div>
    </div>
  </section>

  <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
    <h3 class="mb-3 text-xs font-medium text-fg-primary">键盘</h3>
    <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
      <span class="text-xs text-fg-secondary">空格键</span>
      <div class="flex items-center gap-10">
        <span class="flex items-center gap-1.5 text-xs text-fg-primary">
          <span
            class="flex size-3.5 items-center justify-center rounded-full border border-brand-500"
          >
            <span class="size-1.5 rounded-full bg-brand-500" />
          </span>
          快速预览
        </span>
        <span
          class="flex cursor-not-allowed items-center gap-1.5 text-xs text-fg-muted"
          title="Leaf 暂不支持 Quick Look"
        >
          <span class="size-3.5 rounded-full border border-line-strong" />
          Quick Look
        </span>
        <span
          class="flex cursor-not-allowed items-center gap-1.5 text-xs text-fg-muted"
          title="空格键固定为快速预览"
        >
          <span class="size-3.5 rounded-full border border-line-strong" />
          滚动页面
        </span>
      </div>
    </div>
  </section>
</template>
