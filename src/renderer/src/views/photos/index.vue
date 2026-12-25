<template>
  <div class="photos-page relative flex h-screen flex-row bg-surface-0">
    <!-- 六期：素材库锁屏（启用密码锁后每次进入需解锁） -->
    <div
      v-if="locked"
      class="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-surface-0"
    >
      <span class="text-6xl">🔒</span>
      <p class="text-lg text-fg-primary">素材库已锁定</p>
      <div class="flex items-center gap-2">
        <NInput
          v-model:value="unlockPassword"
          type="password"
          placeholder="输入密码解锁"
          class="w-56 rounded-md border border-line-default bg-surface-1 h-8 px-3 text-sm text-fg-primary"
          @keyup.enter="actions.handleUnlock"
        />
        <NButton type="primary" @click="actions.handleUnlock">解锁</NButton>
      </div>
      <NButton
        v-if="touchIdAvailable"
        data-test="touch-id-unlock"
        :loading="touchIdBusy"
        @click="handleTouchIdUnlock"
      >
        使用 Touch ID 解锁
      </NButton>
    </div>

    <!-- §2.A 拖拽入库遮罩（窗口级拖入文件时显示） -->
    <transition name="fade">
      <div
        v-if="importDragActive"
        class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-brand-500/10 backdrop-blur-sm"
      >
        <div
          class="rounded-xl border-2 border-dashed border-brand-400 bg-surface-1/80 px-8 py-6 text-center text-fg-primary"
        >
          <AppIcon
            icon="context-menu/ic-import-local"
            :size="28"
            class="mx-auto mb-2 text-brand-400"
          />
          <p class="text-sm font-medium">松开以导入素材</p>
        </div>
      </div>
    </transition>

    <!-- Eagle 式布局：检查器/信息栏为「全高右栏」，与工具栏、筛选条、卡片区域全部并排
         （对齐 Eagle 实测——右栏从窗口顶直通到底，工具栏只延伸到右栏左侧）。
         左列 = TitleBar + (侧栏 + 主内容列)；右列 = PhotoInspector / FolderInspector / 资源库信息 -->
    <div class="flex min-w-0 flex-1 flex-col">
      <TitleBar />

      <div class="flex min-h-0 flex-1 flex-row">
        <!-- 左侧栏（Eagle 式：位于工具栏下方，从顶到底） -->
        <div
          v-show="panelVisible"
          class="h-full shrink-0 overflow-hidden border-r border-line-subtle transition-[width] duration-spring ease-out"
          :style="{ width: 'var(--shell-library-panel-w)' }"
        >
          <LibraryPanel />
        </div>

        <!-- 主内容列：筛选行 + 网格/列表 -->
        <div class="flex min-w-0 flex-1 flex-col">
          <FilterBar v-show="filterBarVisible" ref="filterBarRef" />

          <!-- 主内容区：查重视图 / 地图 / 网格或列表（G9：空白区右键菜单） -->
          <div
            ref="contentScrollRef"
            class="app-scroll flex min-h-0 flex-1 flex-col overflow-auto"
            @contextmenu.prevent="openBlankContextMenu"
          >
            <DuplicateGroupsView
              v-if="filters.isDuplicateView.value"
              :groups="scan.duplicateGroups.value"
              :loading="scan.duplicateLoading.value"
              :threshold="scan.SIMILARITY_THRESHOLD"
              :scan-label="scan.scanLabel.value"
              :ignored-count="scan.ignoredGroupCount.value"
              @remove-others="scan.handleRemoveOthers"
              @remove-all-others="scan.handleRemoveAllOthers"
              @set-keep="scan.handleSetKeep"
              @ignore-group="scan.handleIgnoreGroup"
              @restore-ignored="scan.handleRestoreIgnored"
              @export-report="scan.handleExportDuplicateReport"
              @preview-photo="preview.openPhoto"
              @open-scan-settings="scan.openDuplicateScan"
            />
            <div v-else-if="filters.isMapView.value" class="min-h-0 flex-1">
              <!-- 地图视图不渲染子文件夹卡片（地理视角无文件夹语义） -->
              <PhotoMapView :photos="allPhotos" :loading="loading" @select-photo="onPreviewById" />
            </div>
            <!-- FreeformCanvas 不渲染子文件夹卡片：自由网格只摆放素材（folderCards 对该布局恒为空） -->
            <FreeformCanvas
              v-else-if="effectiveLayout === 'freeform'"
              :photos="filters.flatDisplayPhotos.value"
              :selected-set="selectedSet"
              @click-select="handleClickSelectOrFolder"
              @marquee-select="replaceSelection"
              @preview-photo="onPreviewPhoto"
              @context-menu="openPhotoContextMenu"
            />
            <PhotoListView
              v-else-if="effectiveLayout === 'list'"
              ref="photoListRef"
              :sections="filters.displaySections.value"
              :selected-set="selectedSet"
              :is-selection-mode="isSelectionMode"
              :loading="loading"
              :error="loadError"
              :mode="filters.isTrashView.value ? 'trash' : 'normal'"
              :empty-search="filters.isSearchMode.value"
              :has-more="hasMoreForView"
              :nav-active-id="keyboard.navActiveId.value"
              :renaming-id="renamingId"
              :folders="folderCards"
              :selected-folder-ids="selectedFolderIds"
              @select-photo="handleSelectPhotoOrFolder"
              @select-folder="handleSelectFolder"
              @preview-photo="onPreviewPhoto"
              @open-photo="onOpenPhotoExternal"
              @restore-photo="actions.handleRestoreIds([$event])"
              @context-menu="openPhotoContextMenu"
              @drag-photos="handleDragPhotos"
              @click-select="handleClickSelectOrFolder"
              @marquee-select="replaceSelection"
              @rename-commit="onRenameCommit"
              @rename-cancel="renamingId = null"
              @load-more="onLoadMore"
              @retry="data.loadPhotos"
              @clear-search="clearSearchAndFilters"
            />
            <PhotoGrid
              v-else
              ref="photoGridRef"
              :sections="filters.displaySections.value"
              :selected-set="selectedSet"
              :is-selection-mode="isSelectionMode"
              :loading="loading"
              :error="loadError"
              :layout="effectiveLayout"
              :thumb-size="filters.tab.value.thumbSize"
              :display="filters.viewDisplay.value"
              :mode="filters.isTrashView.value ? 'trash' : 'normal'"
              :empty-search="filters.isSearchMode.value"
              :has-more="hasMoreForView"
              :nav-active-id="keyboard.navActiveId.value"
              :renaming-id="renamingId"
              :folders="folderCards"
              :selected-folder-ids="selectedFolderIds"
              @retry="data.loadPhotos"
              @load-more="onLoadMore"
              @rename-commit="onRenameCommit"
              @rename-cancel="renamingId = null"
              @import-folder="actions.handleImportFolder()"
              @install-extension="extensionGuideOpen = true"
              @select-photo="handleSelectPhotoOrFolder"
              @select-folder="handleSelectFolder"
              @preview-photo="onPreviewPhoto"
              @open-photo="onOpenPhotoExternal"
              @toggle-favorite="actions.handleToggleFavorite"
              @restore-photo="actions.handleRestoreIds([$event])"
              @context-menu="openPhotoContextMenu"
              @drag-photos="handleDragPhotos"
              @add-tag="onAddTag"
              @click-select="handleClickSelectOrFolder"
              @marquee-select="replaceSelection"
              @clear-search="clearSearchAndFilters"
            />
          </div>
        </div>
      </div>
    </div>
    <!-- 右侧面板：全高右栏（与工具栏/筛选条/卡片并排；选中=PhotoInspector /
             文件夹视图=FolderInspector / 其余=资源库信息面板） -->
    <PhotoInspector
      v-if="showInspector"
      :photos="data.byIds(selectedIds)"
      :expanded="inspectorExpanded"
      @close="clearSelection"
      @open-folder="openFolderFromInspector"
      @add-to-folder="actions.openFolderModal()"
      @relinked="loadAll"
      @analysis-changed="loadAll"
    />
    <FolderInspector
      v-else-if="inspectorFolder && !previewPhoto"
      :folder="inspectorFolder"
      @close="clearFolderCardSelection"
      @changed="loadAll"
      @open-settings="actions.openFolderSettings(inspectorFolder?.id ?? null)"
    />
    <LibraryInfoPanel v-else-if="showLibraryInfo" :photos="filters.flatDisplayPhotos.value" />

    <!-- 图片预览弹窗 -->
    <PhotoPreview
      v-if="previewPhoto"
      :photo="previewPhoto"
      :grayscale="previewGrayscale"
      :brief-mode="briefMode"
      :autoplay-audio="autoPlayAudio"
      :photos="filters.flatDisplayPhotos.value"
      @close="preview.close"
      @previous="preview.previous"
      @next="preview.next"
      @restart="preview.first"
      @toggle-favorite="actions.handleToggleFavorite"
      @set-rating="actions.handleSetRating"
      @set-description="actions.handleSetDescription"
      @add-tag="actions.handleAddTag"
      @remove-tag="actions.handleRemoveTag"
      @find-similar="onPreviewFindSimilar"
      @renamed="data.loadPhotos"
      @refresh="data.loadPhotos"
      @delete="onPreviewDelete"
    />

    <!-- 标签管理 -->

    <!-- 智能文件夹编辑 -->
    <SmartAlbumModal
      v-if="smartAlbumModalOpen"
      :album="editingSmartAlbum"
      :preset-rules="actions.smartPresetRules.value"
      :available-tags="dictionaryTags"
      @close="smartAlbumModalOpen = false"
      @saved="data.loadSmartAlbums"
    />

    <!-- 文件夹（新建/归组；G10 支持预选父级） -->
    <FolderModal
      v-if="folderModalOpen"
      :photo-ids-to-add="selectedIds"
      :initial-parent="actions.folderModalParentId.value"
      :edit-folder-id="actions.folderSettingsId.value ?? undefined"
      @close="folderModalOpen = false"
      @changed="data.loadFolders"
    />

    <!-- 批量重命名 -->
    <BatchRenameModal
      v-if="batchRenameOpen"
      :photos="data.byIds(selectedIds)"
      @close="batchRenameOpen = false"
      @renamed="data.loadPhotos"
    />

    <!-- 六期：收藏书签 -->
    <BookmarkModal v-if="bookmarkModalOpen" @close="bookmarkModalOpen = false" @saved="loadAll" />

    <!-- F3：格式转换（质量/尺寸自定） -->
    <ConvertModal v-if="convertIds" :ids="convertIds" @close="convertIds = null" />
    <ExportPresetModal />

    <!-- F5：查重扫描设置（模式 × 范围） -->
    <DuplicateScanModal v-if="scan.scanModalOpen.value" @close="scan.scanModalOpen.value = false" />

    <!-- F7：浏览器扩展安装引导 -->
    <ExtensionGuideModal v-if="extensionGuideOpen" @close="extensionGuideOpen = false" />

    <!-- 六期：素材库密码锁设置 -->
    <LockModal
      v-if="lockModalOpen"
      @close="lockModalOpen = false"
      @changed="
        () => {
          lockModalOpen = false
          void actions.refreshLockState()
        }
      "
      @lock="actions.handleQuickLock"
      @touch-id-changed="actions.refreshTouchIdStatus()"
    />

    <!-- C-15：导入失败清单 / 截断报告（重试 + 导出 CSV） -->
    <ImportReportModal
      v-if="importReportOpen"
      :report="importReportData"
      :busy="importing"
      @close="photoImport.importReport.close()"
      @retry="photoImport.importReport.retryFailed()"
      @export="photoImport.importReport.exportCsv()"
    />

    <!-- 危险操作二次确认 / prompt 输入框已全局化（App.vue） -->
    <ContextMenu />
  </div>
</template>

<script setup lang="ts">
import { NButton, NInput } from 'naive-ui'
import { usePhotoContextMenu } from './usePhotoContextMenu'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import ContextMenu from '@components/ContextMenu.vue'
import { useContextMenu } from '@composables/useContextMenu'
import { useToast } from '../../composables/useToast'
import { useRouter } from 'vue-router'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { useLibraryUI } from '@composables/useLibraryUI'
import FilterBar from '@views/photos/components/FilterBar.vue'
import TitleBar from '@components/shell/TitleBar.vue'
import LibraryPanel from '@views/photos/components/LibraryPanel.vue'
import PhotoGrid from '@views/photos/components/PhotoGrid.vue'
import PhotoListView from '@views/photos/components/PhotoListView.vue'
import PhotoPreview from '@views/photos/components/PhotoPreview.vue'
import PhotoInspector from '@views/photos/components/PhotoInspector.vue'
import FolderInspector from '@views/photos/components/FolderInspector.vue'
import LibraryInfoPanel from '@views/photos/components/LibraryInfoPanel.vue'
import SmartAlbumModal from '@views/photos/components/SmartAlbumModal.vue'
import BookmarkModal from '@views/photos/components/BookmarkModal.vue'
import LockModal from '@views/photos/components/LockModal.vue'
import DuplicateGroupsView from '@views/photos/components/DuplicateGroupsView.vue'
import PhotoMapView from '@views/photos/components/PhotoMapView.vue'
import FolderModal from '@views/photos/components/FolderModal.vue'
import BatchRenameModal from '@views/photos/components/BatchRenameModal.vue'
import ConvertModal from '@views/photos/components/ConvertModal.vue'
import ExportPresetModal from '@views/photos/components/ExportPresetModal.vue'
import DuplicateScanModal from '@views/photos/components/DuplicateScanModal.vue'
import ExtensionGuideModal from '@views/photos/components/ExtensionGuideModal.vue'
import ImportReportModal from '@views/photos/components/ImportReportModal.vue'
import FreeformCanvas from '@views/photos/components/FreeformCanvas.vue'
import type { Photo } from '../../types/photo'
import { usePhotoData, bindProcessingProgress, bindViewWatcher } from './composables/usePhotoData'
import { useFolderSharedState } from './components/folderSharedState'
import { usePhotoFilters } from './composables/usePhotoFilters'
import { usePhotoSearch } from './composables/usePhotoSearch'
import { usePhotoActions } from './composables/usePhotoActions'
import { useAiBatch } from './composables/useAiBatch'
import { useDuplicateScan } from './composables/useDuplicateScan'
import { usePreview } from './composables/usePreview'
import { usePhotoKeyboard } from './composables/usePhotoKeyboard'
import { useDialogs } from './composables/useDialogs'
import { usePhotoImport } from './composables/usePhotoImport'
import { usePhotoClipboard } from './composables/usePhotoClipboard'
import { usePhotoSelection } from './composables/usePhotoSelection'
import { useDeepLink } from './composables/useDeepLink'
// 引擎清单与主进程同一份（纯模块，两侧不跑偏）；跨层相对路径，保持 main/utils 为唯一出处
import { useWallpaper } from './composables/useWallpaper'
import { createPhotoIndexHandlers, RECENT_MENU_KEY, RECENT_MENU_LIMIT } from './photoIndexHandlers'
import { createPhotoIndexCommands } from './photoIndexCommands'
import { bindPhotoIndexKeyboard } from './photoIndexKeyboard'
import {
  createFolderCardState,
  startPhotoIndexLifecycle,
  type PhotoIndexUnbinds
} from './photoIndexLifecycle'

const router = useRouter()
const tabs = useLibraryTabs()
const { panelVisible, filterBarVisible } = useLibraryUI()
const photoImport = usePhotoImport()
const clipboard = usePhotoClipboard()
const wallpaper = useWallpaper()
const importDragActive = photoImport.dragActive
const importReportOpen = photoImport.importReport.open
const importReportData = photoImport.importReport.report
const importing = photoImport.importing

// ── 数据与逻辑层（模块单例 composables）──
const data = usePhotoData()
const filters = usePhotoFilters()
const search = usePhotoSearch()
const scan = useDuplicateScan()
const actions = usePhotoActions()
const aiBatch = useAiBatch()
// M3 视觉打标：视觉模型是否已配置（设置 › AI 助手 › 视觉打标）。
// 挂载时拉一次；设置页与本视图分属两个路由，返回时重挂载会重新拉。
const visionReady = ref(false)
const preview = usePreview()
const keyboard = usePhotoKeyboard()
const { pendingConfirm } = useDialogs()

// ── 模板需要的解构（保持模板与旧版相近）──
const { loading, loadError, allPhotos, dictionaryTags } = data
const { previewPhoto, autoPlayAudio } = preview
const {
  locked,
  unlockPassword,
  touchIdAvailable,
  touchIdBusy,
  handleTouchIdUnlock,
  smartAlbumModalOpen,
  folderModalOpen,
  batchRenameOpen,
  bookmarkModalOpen,
  lockModalOpen,
  editingSmartAlbum
} = actions
const { pendingPrompt, requestPrompt } = useDialogs()

// ── 选择状态（模块单例：FilterBar chip / TitleBar 菜单共享）──
const { selectedIds, isSelectionMode, clearSelection, handleSelectPhoto, selectAll } =
  usePhotoSelection()
const filterBarRef = ref<InstanceType<typeof FilterBar> | null>(null)

// ── D-012 自适应布局 + 显示开关 ──
const contentScrollRef = ref<HTMLElement | null>(null)
/** H-01：虚拟网格/列表的定位入口（目标行未挂载时由组件滚动后再查 DOM） */
const photoGridRef = ref<{ scrollToPhoto?: (id: string) => void } | null>(null)
const photoListRef = ref<{ scrollToPhoto?: (id: string) => void } | null>(null)
/** 实际生效布局：文件夹覆盖优先于全局；'auto' 即 Eagle「自适应」justified 布局 */
const effectiveLayout = computed(() => filters.viewLayout.value)
const showInspector = computed(
  () => filters.viewDisplay.value.showInspector && selectedIds.value.length > 0
)
/** 四轮 G13：Eagle 检查器区域常驻——无选中且非文件夹/地图/查重视图时显示资源库信息 */
const showLibraryInfo = computed(
  () =>
    filters.viewDisplay.value.showInspector &&
    !filters.activeFolder.value &&
    !selectedCardFolder.value &&
    !filters.isMapView.value &&
    !filters.isDuplicateView.value
)
/**
 * 特性（Eagle 标志性交互）：网格顶部的子文件夹卡片。
 * 仅在文件夹视图 + 「显示子文件夹内容」关闭（拍平语义下卡片隐藏）时给数；
 * FreeformCanvas 与地图视图不渲染卡片（各自分支不消费该 prop，见下方模板注释）。
 */
const { sortFolderList } = useFolderSharedState()
const folderCards = computed(() =>
  filters.activeFolderId.value &&
  !filters.viewDisplay.value.includeSubfolders &&
  effectiveLayout.value !== 'freeform'
    ? sortFolderList(data.childFolders.value)
    : []
)

// ── 子文件夹卡片选中状态（实现见 photoIndexLifecycle.ts） ──
const {
  selectedFolderIds,
  selectedFolderAnchorId,
  selectedFolderCardId,
  clearFolderCardSelection,
  handleSelectFolder,
  handleSelectPhotoOrFolder,
  handleClickSelectOrFolder,
  replaceSelection
} = createFolderCardState({ filters, folderCards, clearSelection, handleSelectPhoto, keyboard })
/** 检查器展示的主卡片（多选时为最后点击的那张） */
const selectedCardFolder = computed(
  () =>
    (selectedFolderCardId.value
      ? data.childFolders.value.find((f) => f.id === selectedFolderCardId.value)
      : null) ?? null
)
const inspectorFolder = computed(() => selectedCardFolder.value ?? filters.activeFolder.value)
/** 代码审查 P0-10：选中集 Set 化，网格/列表卡片 O(1) 判定 */
const selectedSet = computed(() => new Set(selectedIds.value))

// ── 拖拽载荷 ──

// ── 卡片右键菜单 ──

const menu = useContextMenu()
const toast = useToast()

// —— G-03：右键菜单「最近使用 / 更多」——
// 图标、子菜单类操作不折叠（嵌套层级由 UContextMenu 统一处理），只把低频叶子项收进「更多」。
const MORE_MENU_KEYS = [
  'new-window',
  'open-with',
  'export-csv',
  'move-lib',
  'collage',
  'batch-rename',
  'ai-batch-meta',
  'paste-tags',
  'replace-file',
  'reextract-cover',
  'copy-frame',
  'save-frame',
  'refresh-thumb',
  'reanalyze-color',
  'gray-preview',
  'brief',
  'advanced',
  'set-cover',
  'rate-0',
  'remove-from-folder'
] as const

/** D-012 就地重命名：当前正在重命名的素材 id（F2 / 右键触发） */
const renamingId = ref<string | null>(null)
/** F3：转换参数弹窗（右键「转换为…」→ 质量/尺寸自定） */
const convertIds = ref<string[] | null>(null)
/** F7：浏览器扩展安装引导 */
const extensionGuideOpen = ref(false)
/** R5 黑白预览：右键/⌘G 切换，预览弹窗按此应用灰度滤镜 */
const previewGrayscale = ref(false)
function toggleGrayscale(): void {
  previewGrayscale.value = !previewGrayscale.value
  useToast().info(previewGrayscale.value ? '黑白预览已开启' : '黑白预览已关闭')
}
/** 十八轮 P3：简报模式（Eagle F5）——预览弹窗隐藏全部 UI，纯图片全屏+自动幻灯片 */
const briefMode = ref(false)
/** R5 高级模式（F8 / Eagle 检查器展开）：检查器信息全展开态（右栏宽度固定，不随之变宽） */
const inspectorExpanded = ref(false)

/**
 * 就地重命名入口（右键 / F2 / ⌘R）。
 * 自由网格画布只画缩略图、没有名称行，就地输入框无处安放——该布局退回提示框，
 * 否则 renamingId 无人消费，菜单项点了毫无反应（审查二轮，P1-11 的残留面）。
 */
function beginInlineRename(photo: Photo): void {
  if (effectiveLayout.value === 'freeform') {
    requestPrompt({
      title: '重命名',
      label: '文件名',
      initialValue: photo.fileName,
      confirmLabel: '保存',
      onSubmit: async (name) => {
        await onRenameCommit(photo, name)
      }
    })
    return
  }
  renamingId.value = photo.id
}

async function onRenameCommit(photo: Photo, newName: string): Promise<void> {
  renamingId.value = null
  const trimmed = newName.trim()
  if (!trimmed || trimmed === photo.fileName) return
  const result = await window.api.photos.renamePhotos([{ id: photo.id, name: trimmed }])
  if (result.renamed.length > 0) {
    toast.success('已重命名', { description: result.renamed[0].fileName })
  } else if (result.conflicts.length > 0) {
    toast.error('重命名失败', { description: `「${result.conflicts[0].fileName}」已存在同名文件` })
  }
}

/** G9：网格空白区右键菜单（对齐 Eagle 实测：新建/粘贴/全选/重新加载/文件夹设置） */

/** R3：检查器文件夹归属点击 → 跳到该文件夹视图 */
function openFolderFromInspector(folderId: string): void {
  const folder = data.folders.value.find((f) => f.id === folderId)
  tabs.setView(`folder:${folderId}`, folder?.name ?? '文件夹')
  router.push('/photos').catch(() => {})
}

// ── 页面级交互处理器（实现见 photoIndexHandlers.ts） ──
const {
  handleDragPhotos,
  loadRecentMenuKeys,
  rememberMenuKey,
  pagedViewTarget,
  hasMoreForView,
  onLoadMore,
  aiEntryVisible,
  byIds,
  openFromDeepLink,
  onPreviewFindSimilar,
  onPreviewDelete,
  onPreviewPhoto,
  onOpenPhotoExternal,
  onPreviewById,
  onAddTag
} = createPhotoIndexHandlers({
  selectedIds,
  data,
  filters,
  actions,
  preview,
  scan,
  tabs,
  router,
  toast,
  requestPrompt,
  visionReady,
  openFolderFromInspector
})

/** leaf://item/<id> · leaf://folder/<id>：冷启动（argv）与热启动（open-url）都汇到这一个回调。
 *  校验一律在跳之前做——链接是外部可控输入，id 查不到就是不在本库，不能拿它去猜路径 */
useDeepLink((target) => void openFromDeepLink(target))

// ── 键盘上下文（实现见 photoIndexKeyboard.ts） ──
bindPhotoIndexKeyboard({
  keyboard,
  selectedIds,
  isSelectionMode,
  anyModalOpen,
  actions,
  data,
  filters,
  filterBarRef,
  beginInlineRename,
  inspectorExpanded,
  toggleGrayscale,
  briefMode,
  previewPhoto,
  onPreviewPhoto,
  loadAll: () => loadAll(),
  photoGridRef,
  photoListRef,
  selectAll
})

function anyModalOpen(): boolean {
  return (
    folderModalOpen.value ||
    batchRenameOpen.value ||
    smartAlbumModalOpen.value ||
    bookmarkModalOpen.value ||
    lockModalOpen.value ||
    pendingConfirm.value !== null ||
    pendingPrompt.value !== null ||
    previewPhoto.value !== null
  )
}

const loadAll = async (): Promise<void> => {
  await Promise.all([
    data.loadPhotos(),
    data.loadSmartAlbums(),
    data.loadFolders(),
    data.loadRecycleBin()
  ])
}

const unbinds: PhotoIndexUnbinds = {
  keyboard: null,
  aiBatch: null,
  processing: null,
  viewWatcher: null,
  drag: null,
  paste: null,
  backfilled: null
}
const refreshHandler = (): void => void data.loadPhotos()

/** 十八轮 P3：已安装的第三方文件管理器（Eagle「打开文件所在的位置▸」等价） */
const fileManagers = ref<Array<{ name: string; appPath: string }>>([])

/** A-05：库体检里“打开查重”走全局事件，避免 LibraryPanel 反向依赖 index 的筛选实例 */
function openDuplicatesFromHealth(): void {
  tabs.setView('duplicates', '查重')
}

/** D-08：零结果页一键回到“无关键词 + 无维度筛选” */
function clearSearchAndFilters(): void {
  search.handleSearch('')
  tabs.clearDimensionFilters()
  toast.info('已清除搜索与筛选')
}
onMounted(() => window.addEventListener('leaf:open-duplicates', openDuplicatesFromHealth))
onUnmounted(() => window.removeEventListener('leaf:open-duplicates', openDuplicatesFromHealth))

// ── 命令面板 / 全局事件动作（实现见 photoIndexCommands.ts） ──
const {
  searchTextFromCommand,
  exportSelectedFromCommand,
  rateSelectedFromCommand,
  toggleFavoriteSelectedFromCommand,
  addTagSelectedFromCommand,
  aiSummarySelectedFromCommand,
  moveSelectedFromCommand,
  deleteSelectedFromCommand
} = createPhotoIndexCommands({
  selectedIds,
  toast,
  actions,
  data,
  requestPrompt,
  aiBatch,
  folderModalOpen,
  search,
  filters,
  tabs
})

startPhotoIndexLifecycle({
  unbinds,
  keyboard,
  aiBatch,
  photoImport,
  data,
  actions,
  loadAll,
  fileManagers,
  visionReady,
  search,
  clearSelection,
  tabs,
  selectedIds,
  isSelectionMode,
  preview,
  briefMode,
  filters,
  refreshHandler,
  bindProcessingProgress,
  bindViewWatcher,
  currentRoutePath: () => router.currentRoute.value.path
})

const { openBlankContextMenu, openPhotoContextMenu } = usePhotoContextMenu({
  batchRenameOpen: actions.batchRenameOpen,
  MORE_MENU_KEYS,
  RECENT_MENU_KEY,
  RECENT_MENU_LIMIT,
  actions,
  addTagSelectedFromCommand,
  aiBatch,
  aiEntryVisible,
  aiSummarySelectedFromCommand,
  allPhotos,
  anyModalOpen,
  beginInlineRename,
  briefMode,
  byIds,
  clearFolderCardSelection,
  clearSearchAndFilters,
  clearSelection,
  clipboard,
  contentScrollRef,
  convertIds,
  data,
  deleteSelectedFromCommand,
  dictionaryTags,
  effectiveLayout,
  exportSelectedFromCommand,
  extensionGuideOpen,
  fileManagers,
  filterBarRef,
  filterBarVisible,
  filters,
  folderCards,
  handleClickSelectOrFolder,
  handleDragPhotos,
  handleSelectFolder,
  handleSelectPhoto,
  handleSelectPhotoOrFolder,
  hasMoreForView,
  importDragActive,
  importReportData,
  importReportOpen,
  importing,
  inspectorExpanded,
  inspectorFolder,
  isSelectionMode,
  keyboard,
  loadAll,
  loadError,
  loadRecentMenuKeys,
  loading,
  menu,
  moveSelectedFromCommand,
  onAddTag,
  onLoadMore,
  onOpenPhotoExternal,
  onPreviewById,
  onPreviewDelete,
  onPreviewFindSimilar,
  onPreviewPhoto,
  onRenameCommit,
  openDuplicatesFromHealth,
  openFolderFromInspector,
  openFromDeepLink,
  pagedViewTarget,
  panelVisible,
  pendingConfirm,
  pendingPrompt,
  photoGridRef,
  photoImport,
  photoListRef,
  preview,
  previewGrayscale,
  previewPhoto,
  rateSelectedFromCommand,
  refreshHandler,
  rememberMenuKey,
  renamingId,
  replaceSelection,
  requestPrompt,
  router,
  scan,
  search,
  searchTextFromCommand,
  selectAll,
  selectedCardFolder,
  selectedFolderAnchorId,
  selectedFolderCardId,
  selectedFolderIds,
  selectedIds,
  selectedSet,
  showInspector,
  showLibraryInfo,
  tabs,
  toast,
  toggleFavoriteSelectedFromCommand,
  toggleGrayscale,
  unbindAiBatch: unbinds.aiBatch,
  unbindBackfilled: unbinds.backfilled,
  unbindDrag: unbinds.drag,
  unbindKeyboard: unbinds.keyboard,
  unbindPaste: unbinds.paste,
  unbindProcessing: unbinds.processing,
  unbindViewWatcher: unbinds.viewWatcher,
  visionReady,
  wallpaper
})
</script>
