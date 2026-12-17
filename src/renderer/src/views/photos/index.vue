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
        <input
          v-model="unlockPassword"
          type="password"
          placeholder="输入密码解锁"
          class="w-56 rounded-md border border-line-default bg-surface-1 h-8 px-3 text-sm text-fg-primary focus:outline-none focus:border-brand-500"
          @keyup.enter="actions.handleUnlock"
        />
        <UButton variant="primary" @click="actions.handleUnlock">解锁</UButton>
      </div>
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
    <UContextMenu />
  </div>
</template>

<script setup lang="ts">
import { usePhotoContextMenu } from './usePhotoContextMenu'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import UButton from '@components/ui/UButton.vue'
import UContextMenu from '@components/ui/UContextMenu.vue'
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
import { recordSearchClick } from '@renderer/utils/searchAnalytics'
import { useDeepLink } from './composables/useDeepLink'
import type { DeepLinkTarget } from '@shared/deepLink'
import { isTextFile } from '@shared/assetTypes'
import { hasAiWorthyText } from '@shared/ocrText'
// 引擎清单与主进程同一份（纯模块，两侧不跑偏）；跨层相对路径，保持 main/utils 为唯一出处
import { useWallpaper } from './composables/useWallpaper'
import { resolveFolderSelection } from './utils/folderSelection'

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
const { previewPhoto } = preview
const {
  locked,
  unlockPassword,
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
/** B-12：子文件夹卡片选中集合由页面统一持有（跨网格/列表布局保持，支持⌘/Ctrl 切换与 Shift 连选） */
const selectedFolderIds = ref<string[]>([])
/** 连选锚点：Shift 点击时从锚点到当前卡片的可见顺序范围 */
const selectedFolderAnchorId = ref<string | null>(null)
/** 检查器展示的主卡片（多选时为最后点击的那张） */
const selectedFolderCardId = ref<string | null>(null)
const selectedCardFolder = computed(
  () =>
    (selectedFolderCardId.value
      ? data.childFolders.value.find((f) => f.id === selectedFolderCardId.value)
      : null) ?? null
)
const inspectorFolder = computed(() => selectedCardFolder.value ?? filters.activeFolder.value)
function clearFolderCardSelection(): void {
  selectedFolderIds.value = []
  selectedFolderCardId.value = null
  selectedFolderAnchorId.value = null
}
/** 进入/切换文件夹时，上一层的卡片选中必须失效，避免检查器显示已离开的子夹 */
watch(
  () => filters.activeFolderId.value,
  () => {
    clearFolderCardSelection()
  }
)
function handleSelectFolder(
  id: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {}
): void {
  clearSelection()
  const next = resolveFolderSelection({
    folders: folderCards.value,
    currentIds: selectedFolderIds.value,
    currentPrimaryId: selectedFolderCardId.value,
    anchorId: selectedFolderAnchorId.value,
    clickedId: id,
    modifiers
  })
  selectedFolderIds.value = next.ids
  selectedFolderCardId.value = next.primaryId
  selectedFolderAnchorId.value = next.anchorId
}
/** 点素材即退出卡片选中：检查器在素材/文件夹两种上下文间互斥 */
function handleSelectPhotoOrFolder(photoId: string, selected: boolean): void {
  if (selected) clearFolderCardSelection()
  handleSelectPhoto(photoId, selected)
}
/** ⌘/Shift 连选同样退出卡片上下文（否则检查器仍停在文件夹） */
function handleClickSelectOrFolder(
  photoId: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
): void {
  clearFolderCardSelection()
  keyboard.handleClickSelect(photoId, modifiers)
}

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
const folderCards = computed(() =>
  filters.activeFolderId.value &&
  !filters.viewDisplay.value.includeSubfolders &&
  effectiveLayout.value !== 'freeform'
    ? data.childFolders.value
    : []
)
/** 代码审查 P0-10：选中集 Set 化，网格/列表卡片 O(1) 判定 */
const selectedSet = computed(() => new Set(selectedIds.value))

// ── 拖拽载荷 ──

function handleDragPhotos({ photo, e }: { photo: Photo; e: DragEvent }): void {
  const ids = selectedIds.value.includes(photo.id) ? [...selectedIds.value] : [photo.id]
  const photos = data.byIds(ids)
  // B-24：Alt+拖动 = 系统原生拖出（微信/Figma/资源管理器认 CF_HDROP）。
  // 普通拖动保持内部语义（文件夹/标签命中依赖 application/x-leaf-photos）。
  if (e.altKey && photos.length > 0) {
    void window.api.photos.startDrag(photos.map((p) => p.filePath))
    return
  }
  e.dataTransfer?.setData('application/x-leaf-photos', JSON.stringify(ids))
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'copyMove'
    // §2.D 拖出到外部：提供 file:// URI 列表，可直接落入 Finder/资源管理器
    const uris = photos.map((p) => `file://${p.filePath.replace(/\\/g, '/')}`).join('\r\n')
    if (uris) e.dataTransfer.setData('text/uri-list', uris)
  }
}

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
const RECENT_MENU_KEY = 'leaf.context-recent'
const RECENT_MENU_LIMIT = 5

function loadRecentMenuKeys(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_MENU_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

function rememberMenuKey(key: string): void {
  try {
    const next = [key, ...loadRecentMenuKeys().filter((k) => k !== key)].slice(0, RECENT_MENU_LIMIT)
    localStorage.setItem(RECENT_MENU_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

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
function pagedViewTarget(): 'trash' | 'search' | 'favorites' | 'folder' | 'main' {
  if (filters.isTrashView.value) return 'trash'
  if (filters.isSearchMode.value && data.usePagedSearch()) return 'search'
  if (filters.tab.value.view === 'favorites' && data.usePagedFavorites()) return 'favorites'
  if (
    filters.activeFolderId.value &&
    data.usePagedFolder()
    // 「显示子文件夹内容」开启时文件夹池改为拍平取数（folderIds 下推），
    // 翻页目标仍是同一文件夹池，不再排除（排除会把 load-more 错挂到主池）
  ) {
    return 'folder'
  }
  return 'main'
}
const hasMoreForView = computed(() => {
  // 固定入口视图（未加标签/未分类/最近添加/最近查看）由独立池渲染（审查 P3-35）：
  // 旧实现 hasMore 落到主池，滚动到底反复加载永不显示的页，纯浪费 IPC/CPU
  const view = filters.tab.value.view
  if (!filters.isTrashView.value && ['untagged', 'unsorted', 'recent', 'recents'].includes(view)) {
    return false
  }
  const t = pagedViewTarget()
  if (t === 'trash') return data.trashHasMore.value
  if (t === 'search') return data.searchHasMore.value
  if (t === 'favorites') return data.favoritesHasMore.value
  if (t === 'folder') return data.folderHasMore.value
  return data.mainHasMore.value
})
function onLoadMore(): void {
  const t = pagedViewTarget()
  if (t === 'trash') return data.loadMoreTrash()
  if (t === 'search') return data.loadMoreSearch()
  if (t === 'favorites') return data.loadMoreFavorites()
  if (t === 'folder') return data.loadMoreFolder()
  data.loadMoreMain()
}

/**
 * M3 视觉链入口门禁（D-017 教训的看图版）：位图素材只有「视觉模型已配置」才出现
 * AI 入口——未配置就维持不出现，模型看不到图还摆按钮就是在诱导瞎猜。
 * 有文字信号的素材（正文/OCR/纯文本）不受影响，仍走文本链；判定口径与
 * PhotoPreview 的 hasTextSignal 一致，主进程 suggestVisionMeta 里还有第二道闸。
 */
function aiEntryVisible(ids: string[]): boolean {
  const photos = byIds(ids)
  if (!photos.some((p) => p.kind === 'image') || visionReady.value) return true
  return photos.some(
    (p) =>
      p.kind === 'text' ||
      isTextFile(p.fileName) ||
      hasAiWorthyText(p.docText) ||
      hasAiWorthyText(p.ocrText)
  )
}

function byIds(ids: string[]): Photo[] {
  return data.byIds(ids)
}

/** R3：检查器文件夹归属点击 → 跳到该文件夹视图 */
function openFolderFromInspector(folderId: string): void {
  const folder = data.folders.value.find((f) => f.id === folderId)
  tabs.setView(`folder:${folderId}`, folder?.name ?? '文件夹')
  router.push('/photos').catch(() => {})
}

/** leaf://item/<id> · leaf://folder/<id>：冷启动（argv）与热启动（open-url）都汇到这一个回调。
 *  校验一律在跳之前做——链接是外部可控输入，id 查不到就是不在本库，不能拿它去猜路径 */
useDeepLink((target) => void openFromDeepLink(target))

async function openFromDeepLink(target: DeepLinkTarget): Promise<void> {
  if (target.kind === 'folder') {
    if (!data.folders.value.some((f) => f.id === target.id)) {
      toast.warning('链接里的文件夹不在当前资源库')
      return
    }
    openFolderFromInspector(target.id)
    return
  }
  const photo = await window.api.photos.getById(target.id)
  if (!photo) {
    toast.warning('链接里的素材不在当前资源库')
    return
  }
  router.push('/photos').catch(() => {})
  onPreviewPhoto(photo)
}

function onPreviewFindSimilar(photoId: string): void {
  void scan.handleFindSimilar(photoId)
}

/** 预览内移除：PhotoPreview 已确认过（文案含文件名），这里不再二次确认，
 *  且必须关掉预览——素材已离开展示池，留着会变成翻页两端都禁用、
 *  信息面板全是死数据的死角 */
function onPreviewDelete(photoId: string): void {
  preview.close()
  actions.deleteIdsConfirmed([photoId])
}

/** 打开预览并记录「最近查看」（§3 L4 / §2.B 固定入口） */
function onPreviewPhoto(photo: Photo): void {
  preview.openPhoto(photo)
  void data.setLastViewed(photo.id)
  const query = tabs.active?.searchKeyword ?? ''
  if (query.trim()) recordSearchClick(query, photo.id)
}

/** 设置页「操控·双击文件=在默认应用打开」：双击时改用系统默认应用 */
function onOpenPhotoExternal(photo: Photo): void {
  void window.api.system.openPath(photo.filePath).then((ok) => {
    if (!ok) {
      useToast().error('打开失败', { description: '文件不存在或已被移动' })
    }
  })
}

function onPreviewById(id: string): void {
  preview.openById(id)
  void data.setLastViewed(id)
  const query = tabs.active?.searchKeyword ?? ''
  if (query.trim()) recordSearchClick(query, id)
}

/** 网格浮层「添加标签」：仿右键菜单，对单张打开标签 prompt */
function onAddTag(photo: Photo): void {
  const ids = [photo.id]
  requestPrompt({
    title: '添加标签',
    label: '标签名称',
    initialValue: '',
    confirmLabel: '添加',
    onSubmit: async (tag) => {
      await actions.addTagToMany(ids, tag)
    }
  })
}

// ── 键盘上下文 ──

keyboard.bind({
  selectedIds,
  isSelectionMode,
  anyModalOpen,
  // D-012：搜索框移入 TitleBar，⌘F/⌘J 直接聚焦其输入框
  focusSearch: () => document.getElementById('library-search')?.focus(),
  // 八轮：⌘⇧N 新增文件夹 / ⌘⇧T 标签筛选（Eagle keybinds）
  createFolder: () => actions.createFolderInline(),
  openTagFilter: () => filterBarRef.value?.openTagFilter(),
  beginRename: () => {
    if (selectedIds.value.length !== 1) return
    const only = data.byIds(selectedIds.value)[0]
    if (only) beginInlineRename(only)
  },
  toggleAdvancedMode: () => {
    inspectorExpanded.value = !inspectorExpanded.value
  },
  toggleGrayscale,
  // 十八轮 P3 F5：简报模式——预览已开则切换；未开则用选中项/导航项打开预览并进入简报
  isBriefMode: () => briefMode.value,
  toggleBriefMode: () => {
    if (previewPhoto.value) {
      briefMode.value = !briefMode.value
      return
    }
    const targetId =
      selectedIds.value.length === 1 ? selectedIds.value[0] : keyboard.navActiveId.value
    if (targetId) {
      const p = data.byIds([targetId])[0]
      if (p) {
        briefMode.value = true
        onPreviewPhoto(p)
      }
    }
  },
  duplicateSelected: () => {
    if (selectedIds.value.length !== 1) return
    void window.api.photos.duplicate(selectedIds.value[0]).then((created) => {
      void loadAll()
      useToast().success('已创建副本', { description: created.fileName })
    })
  },
  copyPath: () => {
    void window.api.photos
      .copyText(
        data
          .byIds(selectedIds.value)
          .map((p) => p.filePath)
          .join('\n')
      )
      .then(() => useToast().success('已复制文件路径'))
  },
  // 对齐菜单「复制文件 ⌘C」：原文件进系统剪贴板（Finder 可粘贴）
  copyFiles: () => {
    void (async () => {
      const paths = data.byIds(selectedIds.value).map((p) => p.filePath)
      const ok = await window.api.photos.copyToClipboard(paths)
      if (ok) {
        useToast().success(`已复制 ${paths.length} 个文件`, { description: '可在 Finder 粘贴' })
      } else {
        useToast().error('复制失败', { description: '文件不存在或已被移动' })
      }
    })()
  },
  scrollToPhoto: (id) => {
    // H-01：虚拟网格/列表下目标可能不在 DOM；先交给当前布局滚动到目标行
    if (photoGridRef.value?.scrollToPhoto) {
      photoGridRef.value.scrollToPhoto(id)
      return
    }
    if (photoListRef.value?.scrollToPhoto) {
      photoListRef.value.scrollToPhoto(id)
      return
    }
    document.querySelector(`[data-photo-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  },
  selectMaybeAll: () => selectAll(filters.flatDisplayPhotos.value.map((p) => p.id))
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

// 视图切换：清空瞬态（选择/预览/键盘高亮）──

watch(
  () => tabs.activeView,
  () => {
    selectedIds.value = []
    isSelectionMode.value = false
    preview.close()
    briefMode.value = false
    keyboard.clearNav()
  }
)

// 预览关闭时重置简报模式
watch(previewPhoto, (p) => {
  if (!p) briefMode.value = false
})

// 视图引用失效时由 store.invalidateViews 兜底回图库；
// 这里保证当前视图标题随数据（文件夹/智能夹真名）同步
watch(
  () => [filters.activeFolder.value?.name, filters.activeSmartAlbum.value?.name],
  () => {
    const view = tabs.activeView
    if (view.startsWith('folder:') && filters.activeFolder.value) {
      tabs.syncTitle(filters.activeFolder.value.name)
    } else if (view.startsWith('smart:') && filters.activeSmartAlbum.value) {
      tabs.syncTitle(filters.activeSmartAlbum.value.name)
    }
  }
)

// ── 生命周期 ──

/** R1：替换式选中（不翻转「选择模式」，对齐 Eagle 单击语义） */
function replaceSelection(ids: string[]): void {
  // 空白框选/点击、素材右键都会走到这里：卡片选中态让位于素材选择。
  clearFolderCardSelection()
  clearSelection()
  for (const id of ids) handleSelectPhoto(id, true)
  // 列表页的单击只走这条（网格走 click-select → 会更新高亮项）。不补上锚点的话，
  // 刚点的那一行对 Enter / 空格完全不可见，键盘预览只能回到池首
  keyboard.navActiveId.value = ids.length === 1 ? ids[0] : null
}

const loadAll = async (): Promise<void> => {
  await Promise.all([
    data.loadPhotos(),
    data.loadSmartAlbums(),
    data.loadFolders(),
    data.loadRecycleBin()
  ])
}

let unbindKeyboard: (() => void) | null = null
let unbindAiBatch: (() => void) | null = null
let unbindProcessing: (() => void) | null = null
let unbindViewWatcher: (() => void) | null = null
let unbindDrag: (() => void) | null = null
let unbindPaste: (() => void) | null = null
// 十五轮 A1：存量回填（file_size/尺寸）完成 → 刷新，消除首启「0 KB / —」
let unbindBackfilled: (() => void) | null = null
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

/** G-01：命令面板的选中素材动作；选中集是页面级状态，只能在 index 里接 */
/** E-19：命令面板的自然语言“找”只填搜索词，复用现有搜索/语义档 */
function searchTextFromCommand(e: Event): void {
  const text = e instanceof CustomEvent ? String(e.detail ?? '').trim() : ''
  if (!text) return
  filters.tab.value.searchKeyword = text
  search.handleSearch(text)
}

function exportSelectedFromCommand(): void {
  if (selectedIds.value.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  actions.exportSelected([...selectedIds.value])
}

function rateSelectedFromCommand(e: Event): void {
  if (selectedIds.value.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  const rating = Number((e as CustomEvent<number>).detail)
  if (!Number.isFinite(rating)) return
  void actions.handleBatchUpdate([...selectedIds.value], { rating: rating > 0 ? rating : 0 })
}

/** G-01：命令面板批量收藏——全选已收藏则取消，否则统一收藏 */
function toggleFavoriteSelectedFromCommand(): void {
  const ids = [...selectedIds.value]
  if (ids.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  const target = !data.byIds(ids).every((p) => p.isFavorite)
  void actions.handleBatchUpdate(ids, { isFavorite: target })
}

/** G-01：命令面板批量加标签 */
function addTagSelectedFromCommand(e?: Event): void {
  const ids = [...selectedIds.value]
  if (ids.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  const preset = e instanceof CustomEvent && typeof e.detail === 'string' ? e.detail.trim() : ''
  requestPrompt({
    title: `给 ${ids.length} 项添加标签`,
    label: '标签名称',
    initialValue: preset,
    confirmLabel: '添加',
    onSubmit: async (tag) => {
      await actions.addTagToMany(ids, tag)
    }
  })
}

/** G-01：命令面板触发 AI 批量摘要（确认框在 useAiBatch 内） */
function aiSummarySelectedFromCommand(): void {
  const ids = [...selectedIds.value]
  if (ids.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  void aiBatch.run(ids)
}

function moveSelectedFromCommand(): void {
  if (selectedIds.value.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  folderModalOpen.value = true
}

function deleteSelectedFromCommand(): void {
  if (selectedIds.value.length === 0) {
    toast.info('先在网格里选中素材')
    return
  }
  actions.handleDeleteIds([...selectedIds.value])
}

onMounted(() => {
  window.addEventListener('leaf:search-text', searchTextFromCommand)
  window.addEventListener('leaf:export-selected', exportSelectedFromCommand)
  window.addEventListener('leaf:batch-rating', rateSelectedFromCommand)
  window.addEventListener('leaf:toggle-favorite-selected', toggleFavoriteSelectedFromCommand)
  window.addEventListener('leaf:batch-tag', addTagSelectedFromCommand)
  window.addEventListener('leaf:ai-batch-summary', aiSummarySelectedFromCommand)
  window.addEventListener('leaf:move-selected', moveSelectedFromCommand)
  window.addEventListener('leaf:delete-selected', deleteSelectedFromCommand)
})
onUnmounted(() => {
  window.removeEventListener('leaf:search-text', searchTextFromCommand)
  window.removeEventListener('leaf:export-selected', exportSelectedFromCommand)
  window.removeEventListener('leaf:batch-rating', rateSelectedFromCommand)
  window.removeEventListener('leaf:toggle-favorite-selected', toggleFavoriteSelectedFromCommand)
  window.removeEventListener('leaf:batch-tag', addTagSelectedFromCommand)
  window.removeEventListener('leaf:ai-batch-summary', aiSummarySelectedFromCommand)
  window.removeEventListener('leaf:move-selected', moveSelectedFromCommand)
  window.removeEventListener('leaf:delete-selected', deleteSelectedFromCommand)
})

onMounted(async () => {
  unbindKeyboard = keyboard.bindWindow()
  unbindAiBatch = aiBatch.bind()
  unbindProcessing = bindProcessingProgress()
  unbindViewWatcher = bindViewWatcher()
  unbindDrag = photoImport.bindWindowDrag()
  unbindPaste = photoImport.bindWindowPaste()
  unbindBackfilled = window.api.photos.onBackfilled(() => void data.loadPhotos())
  // 十五轮批6：布局弹层「刷新」按钮
  window.addEventListener('leaf:refresh-photos', refreshHandler)
  onUnmounted(() => window.removeEventListener('leaf:refresh-photos', refreshHandler))
  void actions.refreshLockState()
  void loadAll()
  // 十八轮 P3：加载已安装的第三方文件管理器列表
  try {
    fileManagers.value = await window.api.system.listFileManagers()
  } catch {
    fileManagers.value = []
  }
  // M3：视觉打标入口门禁的数据源（失败按未配置处理，不阻塞首屏）
  try {
    visionReady.value = (await window.api.ai.config()).vision.configured
  } catch {
    visionReady.value = false
  }
})

onUnmounted(() => {
  unbindKeyboard?.()
  unbindAiBatch?.()
  unbindProcessing?.()
  unbindViewWatcher?.()
  unbindDrag?.()
  unbindPaste?.()
  unbindBackfilled?.()
  search.dispose()
  // 代码审查 P1：清空模块级单例的选择/弹窗状态，防跨路由残留
  clearSelection()
  for (const key of [
    'tagManagerOpen',
    'smartAlbumModalOpen',
    'folderModalOpen',
    'batchRenameOpen',
    'bookmarkModalOpen',
    'lockModalOpen'
  ] as const) {
    actions[key].value = false
  }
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
  unbindAiBatch,
  unbindBackfilled,
  unbindDrag,
  unbindKeyboard,
  unbindPaste,
  unbindProcessing,
  unbindViewWatcher,
  visionReady,
  wallpaper
})
</script>
