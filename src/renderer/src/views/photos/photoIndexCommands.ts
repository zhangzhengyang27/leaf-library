/**
 * 素材视图 · 命令面板 / 全局事件动作（从 photos/index.vue 拆出）。
 * 选中集是页面级状态，经 deps 注入；挂载时注册 window 事件、卸载时移除。
 */
import { onMounted, onUnmounted, type Ref } from 'vue'
import type { useToast } from '@composables/useToast'
import type { usePhotoData } from './composables/usePhotoData'
import type { usePhotoFilters } from './composables/usePhotoFilters'
import type { usePhotoSearch } from './composables/usePhotoSearch'
import type { usePhotoActions } from './composables/usePhotoActions'
import type { useAiBatch } from './composables/useAiBatch'
import type { useDialogs } from './composables/useDialogs'
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'

export interface PhotoIndexCommandsDeps {
  selectedIds: Ref<string[]>
  toast: ReturnType<typeof useToast>
  actions: ReturnType<typeof usePhotoActions>
  data: ReturnType<typeof usePhotoData>
  requestPrompt: ReturnType<typeof useDialogs>['requestPrompt']
  aiBatch: ReturnType<typeof useAiBatch>
  folderModalOpen: Ref<boolean>
  search: ReturnType<typeof usePhotoSearch>
  filters: ReturnType<typeof usePhotoFilters>
  tabs: ReturnType<typeof useLibraryTabs>
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoIndexCommands(deps: PhotoIndexCommandsDeps) {
  const {
    selectedIds,
    toast,
    actions,
    data,
    requestPrompt,
    aiBatch,
    folderModalOpen,
    search,
    filters
  } = deps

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

  return {
    searchTextFromCommand,
    exportSelectedFromCommand,
    rateSelectedFromCommand,
    toggleFavoriteSelectedFromCommand,
    addTagSelectedFromCommand,
    aiSummarySelectedFromCommand,
    moveSelectedFromCommand,
    deleteSelectedFromCommand
  }
}
