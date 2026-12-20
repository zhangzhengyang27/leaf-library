<script setup lang="ts">
import { useRouter } from 'vue-router'
import { NButton } from 'naive-ui'
import AppIcon from '@components/AppIcon.vue'
import TitleBar from '@components/shell/TitleBar.vue'
import LibraryPanel from '@views/photos/components/LibraryPanel.vue'
import { useLibraryUI } from '@renderer/composables/useLibraryUI'

defineProps<{
  title: string
  subtitle?: string
  icon?: string
}>()

const router = useRouter()
const { panelVisible } = useLibraryUI()
const goBack = (): void => {
  router.push('/photos').catch(() => {})
}
</script>

<template>
  <div class="frond-page relative flex h-screen flex-row bg-surface-0">
    <div class="flex min-w-0 flex-1 flex-col">
      <TitleBar />
      <div class="flex min-h-0 flex-1 flex-row">
        <div
          v-show="panelVisible"
          class="h-full shrink-0 overflow-hidden border-r border-line-subtle"
          :style="{ width: 'var(--shell-library-panel-w)' }"
        >
          <LibraryPanel />
        </div>

        <div class="flex min-w-0 flex-1 flex-col">
          <header
            class="flex h-12 shrink-0 items-center gap-3 border-b border-line-subtle bg-surface-0 px-5"
          >
            <NButton
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-secondary hover:bg-surface-hover hover:text-fg-primary"
              aria-label="返回素材库"
              @click="goBack"
            >
              <AppIcon icon="ic-modal-back" :size="14" />
            </NButton>
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600"
            >
              <AppIcon :icon="icon || 'ic-toolbar-action'" :size="16" />
            </span>
            <div class="min-w-0 flex-1">
              <h1 class="truncate text-sm font-semibold text-fg-primary">{{ title }}</h1>
              <p v-if="subtitle" class="truncate text-2xs text-fg-muted">{{ subtitle }}</p>
            </div>
            <slot name="actions" />
          </header>

          <section class="min-h-0 flex-1 overflow-hidden bg-surface-0">
            <slot />
          </section>
        </div>
      </div>
    </div>
  </div>
</template>
