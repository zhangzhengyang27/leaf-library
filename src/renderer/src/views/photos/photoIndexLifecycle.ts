/**
 * 素材视图 · 生命周期与文件夹卡片状态（从 photos/index.vue 拆出）：
 * 挂载/卸载时的窗口事件与订阅清理、视图切换瞬态清理、子文件夹卡片多选/连选。
 */
import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { resolveFolderSelection } from './utils/folderSelection'
import type { usePhotoData } from './composables/usePhotoData'
import type { usePhotoFilters } from './composables/usePhotoFilters'
import type { usePhotoActions } from './composables/usePhotoActions'
import type { usePreview } from './composables/usePreview'
import type { usePhotoKeyboard } from './composables/usePhotoKeyboard'
import type { usePhotoSearch } from './composables/usePhotoSearch'
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { useAiBatch } from './composables/useAiBatch'
import type { usePhotoImport } from './composables/usePhotoImport'

export interface PhotoIndexUnbinds {
  keyboard: (() => void) | null
  aiBatch: (() => void) | null
  processing: (() => void) | null
  viewWatcher: (() => void) | null
  drag: (() => void) | null
  paste: (() => void) | null
  backfilled: (() => void) | null
}

export interface PhotoIndexLifecycleDeps {
  unbinds: PhotoIndexUnbinds
  keyboard: ReturnType<typeof usePhotoKeyboard>
  aiBatch: ReturnType<typeof useAiBatch>
  photoImport: ReturnType<typeof usePhotoImport>
  data: ReturnType<typeof usePhotoData>
  actions: ReturnType<typeof usePhotoActions>
  loadAll: () => Promise<void>
  fileManagers: Ref<Array<{ name: string; appPath: string }>>
  visionReady: Ref<boolean>
  search: ReturnType<typeof usePhotoSearch>
  clearSelection: () => void
  tabs: ReturnType<typeof useLibraryTabs>
  selectedIds: Ref<string[]>
  isSelectionMode: Ref<boolean>
  preview: ReturnType<typeof usePreview>
  briefMode: Ref<boolean>
  filters: ReturnType<typeof usePhotoFilters>
  refreshHandler: () => void
  bindProcessingProgress: () => () => void
  bindViewWatcher: () => () => void
  /** 卸载时当前路由路径；进入 /tools 时保留选择，供工具箱「依赖当前选择」的工具使用 */
  currentRoutePath?: () => string
}

export function startPhotoIndexLifecycle(deps: PhotoIndexLifecycleDeps): void {
  const {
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
    currentRoutePath
  } = deps

  // 视图切换：清空瞬态（选择/预览/键盘高亮）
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
  watch(preview.previewPhoto, (p) => {
    if (!p) briefMode.value = false
  })

  // 视图引用失效时由 store.invalidateViews 兜底回图库；保证当前视图标题随数据同步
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

  onMounted(async () => {
    unbinds.keyboard = keyboard.bindWindow()
    unbinds.aiBatch = aiBatch.bind()
    unbinds.processing = bindProcessingProgress()
    unbinds.viewWatcher = bindViewWatcher()
    unbinds.drag = photoImport.bindWindowDrag()
    unbinds.paste = photoImport.bindWindowPaste()
    unbinds.backfilled = window.api.photos.onBackfilled(() => void data.loadPhotos())
    window.addEventListener('leaf:refresh-photos', refreshHandler)
    onUnmounted(() => window.removeEventListener('leaf:refresh-photos', refreshHandler))
    void actions.refreshLockState()
    void loadAll()
    try {
      fileManagers.value = await window.api.system.listFileManagers()
    } catch {
      fileManagers.value = []
    }
    try {
      visionReady.value = (await window.api.ai.config()).vision.configured
    } catch {
      visionReady.value = false
    }
  })

  onUnmounted(() => {
    unbinds.keyboard?.()
    unbinds.aiBatch?.()
    unbinds.processing?.()
    unbinds.viewWatcher?.()
    unbinds.drag?.()
    unbinds.paste?.()
    unbinds.backfilled?.()
    search.dispose()
    // 进入工具箱时保留选中素材（批量重命名/格式转换/媒体处理等工具依赖当前选择）；
    // 离开素材视图到其它页面仍按原口径清理瞬态。
    if (!currentRoutePath?.().startsWith('/tools')) clearSelection()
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
}

export interface FolderCardSelectionModifiers {
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
}

export interface FolderCardStateDeps {
  filters: ReturnType<typeof usePhotoFilters>
  folderCards: Ref<Array<{ id: string }>>
  clearSelection: () => void
  handleSelectPhoto: (id: string, selected: boolean) => void
  keyboard: ReturnType<typeof usePhotoKeyboard>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createFolderCardState(deps: FolderCardStateDeps) {
  const { filters, folderCards, clearSelection, handleSelectPhoto, keyboard } = deps
  const selectedFolderIds = ref<string[]>([])
  const selectedFolderAnchorId = ref<string | null>(null)
  const selectedFolderCardId = ref<string | null>(null)

  function clearFolderCardSelection(): void {
    selectedFolderIds.value = []
    selectedFolderCardId.value = null
    selectedFolderAnchorId.value = null
  }

  watch(
    () => filters.activeFolderId.value,
    () => {
      clearFolderCardSelection()
    }
  )

  function handleSelectFolder(id: string, modifiers: FolderCardSelectionModifiers = {}): void {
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

  function handleSelectPhotoOrFolder(photoId: string, selected: boolean): void {
    if (selected) clearFolderCardSelection()
    handleSelectPhoto(photoId, selected)
  }

  function handleClickSelectOrFolder(
    photoId: string,
    modifiers: FolderCardSelectionModifiers
  ): void {
    clearFolderCardSelection()
    keyboard.handleClickSelect(photoId, modifiers)
  }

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

  return {
    selectedFolderIds,
    selectedFolderAnchorId,
    selectedFolderCardId,
    clearFolderCardSelection,
    handleSelectFolder,
    handleSelectPhotoOrFolder,
    handleClickSelectOrFolder,
    replaceSelection
  }
}
