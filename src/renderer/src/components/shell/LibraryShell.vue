<script setup lang="ts">
/**
 * LibraryShell · 素材库各路由共用的页面壳（TitleBar + 可折叠侧栏 + 右侧 aside 插槽）
 *
 * 背景：photos 与 tags（以及 stats / about）此前各自复制了一套
 * 「TitleBar + 300px LibraryPanel + 主内容列」结构，任何壳层改动都要改多处；
 * AppShell 只负责全局挂载件（命令面板 / Toast / 引导），本组件负责路由页面的壳层。
 *
 * 插槽：
 * - default：主内容列（位于侧栏右侧）
 * - aside：全高右栏（photos 的检查器 / 信息面板）
 * - overlay：根级覆盖层（锁屏、拖拽遮罩、弹窗宿主、右键菜单宿主）
 *
 * 侧栏模式：
 * - collapsible（默认，photos / stats / about）：跟随 useLibraryUI.panelVisible（TitleBar ☰ 开关）
 * - always（tags 标签管理）：侧栏常驻，与 TitleBar 的 shellPanelVisible 口径一致
 */
import { computed } from 'vue'
import TitleBar from './TitleBar.vue'
import LibraryPanel from '@views/photos/components/LibraryPanel.vue'
import { useLibraryUI } from '@composables/useLibraryUI'

const props = withDefaults(
  defineProps<{
    panelMode?: 'collapsible' | 'always'
    animatePanel?: boolean
  }>(),
  {
    panelMode: 'collapsible',
    animatePanel: true
  }
)

const { panelVisible } = useLibraryUI()
const showPanel = computed(() => props.panelMode === 'always' || panelVisible.value)
</script>

<template>
  <div class="relative flex h-screen flex-row bg-surface-0">
    <div class="flex min-w-0 flex-1 flex-col">
      <TitleBar />

      <div class="flex min-h-0 flex-1 flex-row">
        <!-- 应用侧栏（Eagle 式：位于工具栏下方，从顶到底） -->
        <div
          v-show="showPanel"
          class="h-full shrink-0 overflow-hidden border-r border-line-subtle"
          :class="animatePanel ? 'transition-[width] duration-spring ease-out' : ''"
          :style="{ width: 'var(--shell-library-panel-w)' }"
        >
          <LibraryPanel />
        </div>

        <slot />
      </div>
    </div>

    <slot name="aside" />
    <slot name="overlay" />
  </div>
</template>
