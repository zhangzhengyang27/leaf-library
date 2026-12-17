<template>
  <!-- G11 + 二十一轮：底部「导出」胶囊（Eagle 底部右侧紧凑按钮排布） -->
  <footer
    v-if="single"
    class="flex shrink-0 items-center justify-end gap-2 border-t border-line-default py-2 pl-2 pr-10"
  >
    <button
      v-if="canSetWallpaper"
      type="button"
      class="inspector-action"
      title="设为桌面壁纸（可选适配方式）"
      @click="pickWallpaper"
    >
      <AppIcon icon="ic_texture" />
    </button>
    <button
      v-if="canEditImage"
      type="button"
      class="inspector-action"
      :title="editing ? '正在编辑…' : '旋转 / 翻转（就地改库内文件）'"
      :disabled="editing"
      @click="pickImageEdit"
    >
      <AppIcon icon="ic-toolbar-rotate" />
    </button>
    <button
      type="button"
      class="flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-4 text-xs font-medium text-fg-primary transition-colors duration-fast hover:bg-surface-3"
      @click="exportSingle"
    >
      <AppIcon icon="ic-inspector-export" :size="13" />
      导出
    </button>
  </footer>
  <footer
    v-else-if="photosCount > 0"
    class="flex shrink-0 items-center gap-1 border-t border-line-default px-2 py-1.5"
  >
    <button
      type="button"
      class="inspector-action"
      title="在文件管理器中显示"
      @click="revealInFolder"
    >
      <AppIcon icon="context-menu/ic-open-finder" />
    </button>
    <button type="button" class="inspector-action" title="复制文件" @click="copyFiles">
      <AppIcon icon="context-menu/ic-file-copy" />
    </button>
    <button type="button" class="inspector-action" title="批量重命名" @click="renameBatch()">
      <AppIcon icon="context-menu/ic-rename" />
    </button>
    <span class="ml-auto truncate text-[10px] text-fg-tertiary"> {{ photosCount }} 项 </span>
  </footer>

  <!-- 十五轮 B9：右下角帮助圆钮（Eagle 检查器形态） -->
  <button
    type="button"
    class="absolute bottom-3 right-3 z-20 flex size-7 items-center justify-center rounded-full border border-line-default bg-surface-1 text-xs font-medium text-fg-muted shadow-sm transition-colors hover:bg-surface-hover hover:text-fg-primary"
    title="帮助与快捷键（⌘K）"
    @click="openHelp"
  >
    ?
  </button>
</template>

<script setup lang="ts">
import AppIcon from '@components/AppIcon.vue'

defineProps<{
  single: boolean
  photosCount: number
  canSetWallpaper: boolean
  canEditImage: boolean
  editing: boolean
  pickWallpaper: (e: MouseEvent) => void
  pickImageEdit: (e: MouseEvent) => void
  exportSingle: () => Promise<void>
  revealInFolder: () => void
  copyFiles: () => Promise<void>
  renameBatch: () => void
  openHelp: () => void
}>()
</script>
