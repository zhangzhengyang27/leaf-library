<script setup lang="ts">
/**
 * LibraryPanel · Eagle 式树形侧栏（D-011 + 三轮 G3~G7/G10 对齐 Eagle 实测）
 * 页面逻辑见 ./useLibraryPanel.ts。
 */
import AppIcon from '@components/AppIcon.vue'
import UTooltip from '@components/ui/UTooltip.vue'
import PanelRow from './LibraryPanelRow.vue'
import AutoTagModal from './AutoTagModal.vue'
import LibraryHealthModal from './LibraryHealthModal.vue'
import OperationHistoryModal from './OperationHistoryModal.vue'
import { useLibraryPanel } from './useLibraryPanel'

const {
  EAGLE_FOLDER_COLOR,
  FOLDER_COLORS,
  FOLDER_ICON_EMOJIS,
  actions,
  activeLibraryName,
  applyFolderColor,
  autoScrollDir,
  autoScrollTimer,
  autoTagFolder,
  cancelFolderRename,
  cancelMerge,
  clearDragOver,
  cloneFolder,
  collapsedGroups,
  commitFolderRename,
  copyText,
  data,
  dragOverKey,
  dragOverKind,
  expandedFolderIds,
  expandedSmartIds,
  fixedItems,
  flatFolders,
  flatSmartItems,
  folderIncludesSubfolders,
  folderSort,
  hasPhotoPayload,
  healthOpen,
  historyOpen,
  inTagManager,
  isActive,
  isDescendantFolder,
  libraryList,
  matchesFilter,
  menu,
  mergeProgress,
  moveFolder,
  offMergeProgress,
  onAutoTagChanged,
  onDragEscape,
  onDragFinished,
  onDrop,
  onRowDragOver,
  onSidebarVisibility,
  openAutoTagDialog,
  openDuplicatesFromHealth,
  openFolderMenu,
  openItem,
  openLibraryMenu,
  openQuickMenu,
  openSmartAlbumFromHealth,
  openSmartMenu,
  openTagManager,
  openTrashMenu,
  photoImport,
  quickAccessIds,
  quickItems,
  reloadLibraries,
  renamingFolderId,
  requestConfirm,
  requestPrompt,
  route,
  setFolderSort,
  sideFilter,
  sidebarVis,
  sortFolderList,
  stopAutoScroll,
  switchToLibrary,
  switchingTo,
  tabs,
  toggleAllExpand,
  toggleExpand,
  toggleFolderExpand,
  toggleGroup,
  toggleQuickAccess,
  toggleShowSubContent,
  toggleSiblingExpand,
  toggleSmartExpand,
  treeScroll,
  unlockedFolderIds,
  updateAutoScroll,
  vis
} = useLibraryPanel()
</script>

<template>
  <aside
    class="relative flex h-full w-full shrink-0 flex-col overflow-hidden bg-[rgba(44,47,50,0.03)] dark:bg-[rgba(248,249,251,0.03)]"
  >
    <div ref="treeScroll" class="flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3 pt-2">
      <!-- 库名行（Eagle：整行点击弹出资源库菜单；回「全部」走「全部」项） -->
      <div
        class="mb-2 flex h-10 items-center rounded-md px-1 transition-colors duration-fast hover:bg-surface-hover"
      >
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left focus-visible:shadow-ring-focus focus-visible:outline-none"
          :aria-label="`切换资源库：${activeLibraryName}`"
          @click="openLibraryMenu($event)"
        >
          <span
            class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-white shadow-sm"
          >
            <AppIcon icon="ic_folder-close" />
          </span>
          <span class="min-w-0 truncate text-[13px] font-semibold text-fg-primary">{{
            activeLibraryName
          }}</span>
          <AppIcon icon="ic_unfold-more" :size="13" class="ml-0.5 shrink-0 text-fg-muted" />
        </button>
      </div>

      <!-- 固定项（G3：Eagle 顺序；十二轮按设置页·左栏开关过滤） -->
      <div class="mb-1">
        <PanelRow
          v-for="item in fixedItems.filter((i) => (i.key === 'all' ? true : vis(i.key)))"
          :key="item.key"
          :item="item"
          :active="item.key === 'tag-manager' ? inTagManager : isActive(item.view)"
          @open="openItem(item)"
          @contextmenu="item.key === 'trash' && openTrashMenu($event)"
        />
      </div>

      <!-- 智能文件夹（G4/G6：组头无计数；预置行收藏/最近添加/最近查看；＋常驻） -->
      <div v-if="vis('smartGroup')" class="mb-1">
        <div class="group flex items-center pl-2 pr-1 pb-1">
          <span class="mr-0.5 select-none text-xs font-medium text-fg-muted">智能文件夹</span>
          <button
            type="button"
            class="flex size-4 items-center justify-center rounded-sm text-fg-muted opacity-0 transition-all duration-fast group-hover:opacity-100 hover:text-fg-primary"
            :aria-expanded="!collapsedGroups.has('smart')"
            :aria-label="collapsedGroups.has('smart') ? '展开智能文件夹' : '折叠智能文件夹'"
            @click="toggleGroup('smart')"
          >
            <AppIcon
              icon="ic-arrow-right"
              :size="12"
              :class="collapsedGroups.has('smart') ? '' : 'rotate-90'"
            />
          </button>
          <div class="min-w-2 flex-1" />
          <UTooltip content="新增智能文件夹" position="right">
            <button
              type="button"
              class="flex size-5 items-center justify-center rounded-sm text-fg-muted opacity-0 transition-all duration-fast group-hover:opacity-100 hover:bg-surface-hover hover:text-fg-primary"
              aria-label="新增智能文件夹"
              @click="actions.openSmartAlbumModal(null)"
            >
              <AppIcon icon="ic-sidebar-add" :size="13" />
            </button>
          </UTooltip>
        </div>
        <template v-if="!collapsedGroups.has('smart')">
          <!-- M4 嵌套智能夹：照文件夹树范式（▸ 逐行折叠 + depth 缩进参考线，无新色值） -->
          <PanelRow
            v-for="node in flatSmartItems.filter((n) => matchesFilter(n.item.title))"
            :key="node.item.key"
            :item="node.item"
            :active="isActive(node.item.view)"
            :indent="false"
            :style="{ paddingLeft: `${8 + node.depth * 16}px` }"
            :expandable="node.hasChildren"
            :expanded="node.expanded"
            :depth="node.depth"
            @open="openItem(node.item)"
            @toggle-expand="toggleSmartExpand(node.item.key.slice(6))"
            @contextmenu="openSmartMenu(node.item, $event)"
          />
        </template>
      </div>

      <!-- 快速访问（二十四轮：Eagle 右键「添加至"快速访问"」，收藏文件夹） -->
      <div v-if="vis('quickGroup') && quickItems.length > 0" class="mb-1">
        <div class="group flex items-center pl-2 pr-1 pb-1">
          <span class="select-none text-xs font-medium text-fg-muted">快速访问</span>
          <button
            type="button"
            class="flex size-4 items-center justify-center rounded-sm text-fg-muted opacity-0 transition-all duration-fast group-hover:opacity-100 hover:text-fg-primary"
            :aria-expanded="!collapsedGroups.has('quick')"
            :aria-label="collapsedGroups.has('quick') ? '展开快速访问' : '折叠快速访问'"
            @click="toggleGroup('quick')"
          >
            <AppIcon
              icon="ic-arrow-right"
              :size="12"
              :class="collapsedGroups.has('quick') ? '' : 'rotate-90'"
            />
          </button>
        </div>
        <template v-if="!collapsedGroups.has('quick')">
          <PanelRow
            v-for="qItem in quickItems.filter((i) => matchesFilter(i.title))"
            :key="qItem.key"
            :item="qItem"
            :active="isActive(qItem.view)"
            @open="openItem(qItem)"
            @contextmenu="openQuickMenu(qItem, $event)"
          />
        </template>
      </div>

      <!-- 文件夹（组头带总数；树行 G7 逐行折叠） -->
      <div v-if="vis('folderGroup')" class="mb-1">
        <div class="group flex items-center pl-2 pr-1 pb-1">
          <span class="select-none text-xs font-medium text-fg-muted"
            >文件夹 ({{ data.folders.value.length }})</span
          >
          <button
            type="button"
            class="flex size-4 items-center justify-center rounded-sm text-fg-muted opacity-0 transition-all duration-fast group-hover:opacity-100 hover:text-fg-primary"
            :aria-expanded="!collapsedGroups.has('folder')"
            :aria-label="collapsedGroups.has('folder') ? '展开文件夹' : '折叠文件夹'"
            @click="toggleGroup('folder')"
          >
            <AppIcon
              icon="ic-arrow-right"
              :size="12"
              :class="collapsedGroups.has('folder') ? '' : 'rotate-90'"
            />
          </button>
          <div class="min-w-2 flex-1" />
          <UTooltip content="新建文件夹" position="right">
            <button
              type="button"
              class="flex size-5 items-center justify-center rounded-sm text-fg-muted opacity-0 transition-all duration-fast group-hover:opacity-100 hover:bg-surface-hover hover:text-fg-primary"
              aria-label="新建文件夹"
              @click="actions.createFolderInline()"
            >
              <AppIcon icon="ic-sidebar-add" :size="13" />
            </button>
          </UTooltip>
        </div>
        <template v-if="!collapsedGroups.has('folder')">
          <PanelRow
            v-for="node in flatFolders.filter((n) => matchesFilter(n.item.title))"
            :key="node.item.key"
            :item="node.item"
            :active="isActive(node.item.view)"
            :indent="false"
            :style="{ paddingLeft: `${8 + node.depth * 16}px` }"
            :expandable="node.hasChildren"
            :expanded="node.expanded"
            :depth="node.depth"
            :drop-target="true"
            :drag-over="dragOverKey === node.item.key"
            :drag-over-kind="dragOverKey === node.item.key ? dragOverKind : null"
            :editing="renamingFolderId === node.item.key.slice(7)"
            @open="openItem(node.item)"
            @toggle-expand="toggleFolderExpand(node.item.key.slice(7))"
            @contextmenu="openFolderMenu(node.item, $event)"
            @edit-commit="commitFolderRename(node.item.key.slice(7), $event)"
            @edit-cancel="cancelFolderRename"
            @drag-over="onRowDragOver(node.item, $event)"
            @drag-leave="dragOverKey === node.item.key && clearDragOver()"
            @drop="onDrop(node.item, $event)"
          />
        </template>
      </div>
    </div>

    <!-- D-013 底部筛选框（对齐 Eagle 侧栏筛选） -->
    <div class="shrink-0 border-t border-line-subtle p-2">
      <div class="relative">
        <span class="absolute left-2 top-1/2 -translate-y-1/2 text-fg-muted">
          <AppIcon icon="ic_search" :size="12" />
        </span>
        <input
          v-model="sideFilter"
          type="text"
          placeholder="筛选"
          class="h-8 w-full rounded-md border border-line-default bg-surface-1 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none focus:border-brand-500"
        />
      </div>
    </div>

    <!-- B-16：合并进度（主进程按 100 条一块提交并推送；取消只停后续块，已提交块保留） -->
    <div
      v-if="mergeProgress"
      class="mx-2 mb-2 rounded-lg border border-line-default bg-surface-1 p-2 shadow-sm"
    >
      <div class="mb-1 flex items-center justify-between text-[11px] text-fg-secondary">
        <span>
          {{
            mergeProgress.phase === 'tags'
              ? '正在合并标签…'
              : mergeProgress.phase === 'done'
                ? '合并收尾…'
                : `正在合并素材 ${mergeProgress.current}/${mergeProgress.total}`
          }}
        </span>
        <button
          type="button"
          class="rounded px-1 text-[11px] text-fg-muted hover:text-danger-600"
          @click="cancelMerge()"
        >
          取消
        </button>
      </div>
      <div class="h-1 overflow-hidden rounded-full bg-surface-3">
        <div
          class="h-full bg-brand-500 transition-[width] duration-200"
          :style="{
            width:
              mergeProgress.total > 0
                ? `${Math.min(100, (mergeProgress.current / mergeProgress.total) * 100)}%`
                : '8%'
          }"
        />
      </div>
    </div>

    <LibraryHealthModal
      :open="healthOpen"
      @close="healthOpen = false"
      @open-duplicates="openDuplicatesFromHealth"
      @open-smart-album="openSmartAlbumFromHealth"
    />

    <OperationHistoryModal :open="historyOpen" @close="historyOpen = false" />

    <!-- 二十四轮：自动标签可视化编辑器（Eagle 设置自动标签对话框） -->
    <AutoTagModal
      v-if="autoTagFolder"
      :folder="autoTagFolder"
      :dictionary-tags="data.dictionaryTags.value.map((t) => t.name)"
      @close="autoTagFolder = null"
      @changed="onAutoTagChanged"
    />

    <!-- A-09：切库 = 应用重启，遮罩明确告知“正在保存并重启”，避免误以为点击无效 -->
    <Teleport to="body">
      <div
        v-if="switchingTo"
        class="fixed inset-0 grid place-items-center bg-black/55 p-6"
        style="z-index: 1110"
        role="status"
        aria-live="polite"
      >
        <div
          class="flex w-[360px] max-w-full flex-col items-center rounded-xl border border-line-default bg-surface-1 px-6 py-7 text-center shadow-2xl"
        >
          <svg
            class="mb-4 size-7 animate-spin text-brand-500"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" opacity="0.2" />
            <path
              d="M21 12a9 9 0 0 0-9-9"
              stroke="currentColor"
              stroke-width="3"
              stroke-linecap="round"
            />
          </svg>
          <p class="text-sm font-medium text-fg-primary">正在切换到「{{ switchingTo }}」</p>
          <p class="mt-2 text-[11px] leading-relaxed text-fg-muted">
            正在保存并重新加载应用。应用会自动重新打开，不需要手动启动。
          </p>
        </div>
      </div>
    </Teleport>

    <!-- C-13：拖动时明确落点语义与取消方式（不遮挡列表，Esc 由 onDragEscape 处理） -->
    <div
      v-if="dragOverKey && dragOverKind"
      class="pointer-events-none absolute inset-x-2 bottom-2 z-10 rounded-md border border-line-default bg-surface-3/95 px-2 py-1.5 text-center text-[11px] text-fg-secondary shadow-sm backdrop-blur"
    >
      {{
        dragOverKind === 'forbidden'
          ? '此处不接受该类型，松开不会执行'
          : `松开鼠标${dragOverKind === 'copy' ? '复制' : '移动到'}文件夹 · 按 Esc 取消`
      }}
    </div>
  </aside>
</template>
