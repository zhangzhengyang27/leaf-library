/**
 * 素材视图 · 键盘上下文绑定（从 photos/index.vue 拆出）。
 */
import { useToast } from '@composables/useToast'
import type { Ref } from 'vue'
import type { Photo } from '@renderer/types/photo'
import type { usePhotoKeyboard } from './composables/usePhotoKeyboard'
import type { usePhotoData } from './composables/usePhotoData'
import type { usePhotoFilters } from './composables/usePhotoFilters'
import type { usePhotoActions } from './composables/usePhotoActions'

export interface PhotoIndexKeyboardDeps {
  keyboard: ReturnType<typeof usePhotoKeyboard>
  selectedIds: Ref<string[]>
  isSelectionMode: Ref<boolean>
  anyModalOpen: () => boolean
  actions: ReturnType<typeof usePhotoActions>
  data: ReturnType<typeof usePhotoData>
  filters: ReturnType<typeof usePhotoFilters>
  filterBarRef: Ref<{ openTagFilter?: () => void } | null>
  beginInlineRename: (photo: Photo) => void
  inspectorExpanded: Ref<boolean>
  toggleGrayscale: () => void
  briefMode: Ref<boolean>
  previewPhoto: Ref<Photo | null>
  onPreviewPhoto: (photo: Photo) => void
  loadAll: () => Promise<void>
  photoGridRef: Ref<{ scrollToPhoto?: (id: string) => void } | null>
  photoListRef: Ref<{ scrollToPhoto?: (id: string) => void } | null>
  selectAll: (ids: string[]) => void
}

export function bindPhotoIndexKeyboard(deps: PhotoIndexKeyboardDeps): void {
  const {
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
    loadAll,
    photoGridRef,
    photoListRef,
    selectAll
  } = deps

  keyboard.bind({
    selectedIds,
    isSelectionMode,
    anyModalOpen,
    // D-012：搜索框移入 TitleBar，⌘F/⌘J 直接聚焦其输入框
    focusSearch: () => document.getElementById('library-search')?.focus(),
    // 八轮：⌘⇧N 新增文件夹 / ⌘⇧T 标签筛选（Eagle keybinds）
    createFolder: () => actions.createFolderInline(),
    openTagFilter: () => filterBarRef.value?.openTagFilter?.(),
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
}
