/**
 * 素材视图 · 页面级交互处理器（从 photos/index.vue 拆出）：
 * 拖拽载荷、最近菜单、分页视图目标、AI 入口门禁、深链定位、预览/标签/重命名入口。
 */
import { computed, type Ref } from 'vue'
import type { Router } from 'vue-router'
import type { Photo } from '../../types/photo'
import type { DeepLinkTarget } from '@shared/deepLink'
import { isBitmapImageAsset, isTextualAsset } from '@shared/assetVisuals'
import { hasAiWorthyText } from '@shared/ocrText'
import { useToast } from '@composables/useToast'
import { recordSearchClick } from '@renderer/utils/searchAnalytics'
import type { useToast as useToastType } from '@composables/useToast'
import type { usePhotoData } from './composables/usePhotoData'
import type { usePhotoFilters } from './composables/usePhotoFilters'
import type { usePhotoActions } from './composables/usePhotoActions'
import type { usePhotoSelection } from './composables/usePhotoSelection'
import type { usePreview } from './composables/usePreview'
import type { useDuplicateScan } from './composables/useDuplicateScan'
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { useDialogs } from './composables/useDialogs'

export const RECENT_MENU_KEY = 'leaf.context-recent'
export const RECENT_MENU_LIMIT = 5

export interface PhotoIndexHandlersDeps {
  selectedIds: ReturnType<typeof usePhotoSelection>['selectedIds']
  data: ReturnType<typeof usePhotoData>
  filters: ReturnType<typeof usePhotoFilters>
  actions: ReturnType<typeof usePhotoActions>
  preview: ReturnType<typeof usePreview>
  scan: ReturnType<typeof useDuplicateScan>
  tabs: ReturnType<typeof useLibraryTabs>
  router: Router
  toast: ReturnType<typeof useToastType>
  requestPrompt: ReturnType<typeof useDialogs>['requestPrompt']
  visionReady: Ref<boolean>
  openFolderFromInspector: (folderId: string) => void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoIndexHandlers(deps: PhotoIndexHandlersDeps) {
  const {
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
  } = deps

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

  // —— G-03：右键菜单「最近使用 / 更多」——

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
      const next = [key, ...loadRecentMenuKeys().filter((k) => k !== key)].slice(
        0,
        RECENT_MENU_LIMIT
      )
      localStorage.setItem(RECENT_MENU_KEY, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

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
    if (
      !filters.isTrashView.value &&
      ['untagged', 'unsorted', 'recent', 'recents'].includes(view)
    ) {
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
    if (!photos.some(isBitmapImageAsset) || visionReady.value) return true
    return photos.some(
      (p) => isTextualAsset(p) || hasAiWorthyText(p.docText) || hasAiWorthyText(p.ocrText)
    )
  }

  function byIds(ids: string[]): Photo[] {
    return data.byIds(ids)
  }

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
  function onPreviewPhoto(photo: Photo, options?: { autoplayAudio?: boolean }): void {
    preview.openPhoto(photo, options)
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

  return {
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
  }
}
