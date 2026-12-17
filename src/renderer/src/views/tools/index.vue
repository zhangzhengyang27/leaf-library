<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@components/AppIcon.vue'
import UBadge from '@components/ui/UBadge.vue'
import TitleBar from '@components/shell/TitleBar.vue'
import LibraryPanel from '../photos/components/LibraryPanel.vue'
import { useLibraryUI } from '@renderer/composables/useLibraryUI'
import ToolsNav from './components/ToolsNav.vue'
import ToolPanelHost from './components/ToolPanelHost.vue'
import { getCategoryById } from './toolCatalog'
import { useToolsPage } from './useToolsPage'

const router = useRouter()
const { panelVisible } = useLibraryUI()
const {
  query,
  category,
  activeTool,
  activeToolId,
  favoriteIds,
  favoriteTools,
  recentTools,
  groups,
  selectTool,
  toggleFavorite
} = useToolsPage()

const activeCategoryLabel = computed(() => getCategoryById(activeTool.value.category).label)

function openSettings(): void {
  router.push('/settings').catch(() => {
    /* ignore */
  })
}
</script>

<template>
  <div class="tools-page relative flex h-screen flex-row bg-surface-0">
    <div class="flex min-w-0 flex-1 flex-col">
      <TitleBar />

      <div class="flex min-h-0 flex-1 flex-row">
        <!-- 左侧栏：复用素材库树形侧栏，「工具箱」行保持高亮 -->
        <div
          v-show="panelVisible"
          class="h-full shrink-0 overflow-hidden border-r border-line-subtle"
          :style="{ width: 'var(--shell-library-panel-w)' }"
        >
          <LibraryPanel />
        </div>

        <!-- 工具区：标题条 + 工具导航 + 当前工具面板 -->
        <div class="flex min-w-0 flex-1 flex-col">
          <header
            class="flex h-12 shrink-0 items-center gap-3 border-b border-line-subtle bg-surface-0 px-5"
          >
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600"
            >
              <AppIcon :icon="activeTool.icon" :size="16" />
            </span>
            <div class="min-w-0 flex-1">
              <h1 class="truncate text-sm font-semibold text-fg-primary">
                {{ activeTool.name }}
              </h1>
              <p class="truncate text-[11px] text-fg-muted">{{ activeTool.description }}</p>
            </div>
            <UBadge variant="neutral" class="shrink-0">{{ activeCategoryLabel }}</UBadge>
          </header>

          <div class="flex min-h-0 flex-1 flex-row">
            <ToolsNav
              v-model:query="query"
              v-model:category="category"
              :groups="groups"
              :active-tool-id="activeToolId"
              :favorite-ids="favoriteIds"
              :favorite-tools="favoriteTools"
              :recent-tools="recentTools"
              @select="selectTool"
              @toggle-favorite="toggleFavorite"
              @open-settings="openSettings"
            />

            <section class="min-w-0 flex-1 overflow-hidden bg-surface-0" aria-label="工具面板">
              <ToolPanelHost :tool="activeTool" @open-tool="selectTool" />
            </section>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
