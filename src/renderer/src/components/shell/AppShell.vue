<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import LibraryCommandPalette from './LibraryCommandPalette.vue'
import { useModuleShortcuts } from '../../composables/useModuleShortcuts'
import { useShortcutDispatcher } from '../../composables/useShortcutDispatcher'
import { useTheme } from '../../composables/useTheme'

useModuleShortcuts()
useShortcutDispatcher()
useTheme().initTheme()
const { t } = useI18n()
</script>

<template>
  <div class="LeafAppShell h-screen flex flex-col bg-surface-0">
    <!-- G-04：键盘用户首个 Tab 可跳过顶栏/侧栏直达内容 -->
    <a
      href="#leaf-main"
      class="sr-only z-[1200] rounded-md bg-surface-3 px-3 py-2 text-sm text-fg-primary shadow-md focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:outline-none focus:shadow-ring-focus"
    >
      {{ t('common.skipToContent') }}
    </a>
    <!-- app-scroll：router scrollBehavior 统一复位/恢复滚动的标记类（BUGS.md B3） -->
    <main id="leaf-main" tabindex="-1" class="app-scroll min-h-0 flex-1 overflow-auto outline-none">
      <slot />
    </main>
    <!-- 命令面板（⌘K，全局唯一，含库内命令）-->
    <LibraryCommandPalette />
  </div>
</template>
