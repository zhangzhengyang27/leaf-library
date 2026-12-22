/**
 * 素材库分页窗口取数：回收站、收藏、文件夹视图（阶段 1/2）。
 * 由 usePhotoData 注入窗口池 ref 与标注数刷新回调，行为与原单文件实现一致。
 */
import { ref, type Ref } from 'vue'
import type { Photo } from '@renderer/types/photo'
import type { SmartAlbumRules } from '@shared/smartAlbumRules'

export interface PhotoPagedDeps {
  recycleBinPhotos: Ref<Photo[]>
  recycleCount: Ref<number>
  favoritesPhotos: Ref<Photo[]>
  folderPhotos: Ref<Photo[]>
  refreshAnnotationCounts: (ids: readonly string[]) => void | Promise<void>
  getPagedFilters: () => SmartAlbumRules | undefined
  /** 客户端专属筛选（如字体安装态）激活时，分页池无法下推 SQL，强制回退全量路径 */
  hasClientOnlyFilter?: () => boolean
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function createPhotoPagedViews(deps: PhotoPagedDeps) {
  const {
    recycleBinPhotos,
    recycleCount,
    favoritesPhotos,
    folderPhotos,
    refreshAnnotationCounts,
    getPagedFilters,
    hasClientOnlyFilter
  } = deps

  // ── 分页化阶段 1：回收站窗口取数（docs/PAGINATION_DESIGN.md 阶段 1）──
  // 回滚开关：localStorage 置 'leaf:use-paged-trash' = '0' 即恢复全量路径。
  // recycleBinPhotos 语义不变（仍是「已加载的回收站素材」），展示管线零改动；
  // 差别只在它是「前 N 页累积」而非整表。
  const PAGED_TRASH_KEY = 'leaf:use-paged-trash'
  const TRASH_PAGE_SIZE = 200
  const trashCursor = ref<string | null>(null)
  const trashHasMore = ref(false)
  let trashPageInFlight = false
  /** 在飞期间又来了 reset（清空/恢复后重载）：记下待重置，本轮落地后重取 */
  let trashPendingReset = false

  function usePagedTrash(): boolean {
    try {
      return localStorage.getItem(PAGED_TRASH_KEY) !== '0'
    } catch {
      return true
    }
  }

  const loadTrashPage = async (reset: boolean): Promise<void> => {
    if (trashPageInFlight) {
      if (reset) trashPendingReset = true
      return
    }
    if (!reset && !trashHasMore.value) return
    trashPageInFlight = true
    try {
      let doReset = reset
      for (;;) {
        trashPendingReset = false
        const page = await window.api.photos.getPage({
          view: 'trash',
          sort: 'deleted_at',
          desc: true,
          cursor: doReset ? undefined : (trashCursor.value ?? undefined),
          limit: TRASH_PAGE_SIZE
        })
        if (trashPendingReset) {
          doReset = true
          continue
        }
        recycleBinPhotos.value = doReset ? page.items : [...recycleBinPhotos.value, ...page.items]
        recycleCount.value = page.total
        trashCursor.value = page.nextCursor
        trashHasMore.value = page.nextCursor !== null
        // M3：回收站窗口落地即刷新标注数
        void refreshAnnotationCounts(page.items.map((p) => p.id))
        break
      }
    } catch (error) {
      console.error('加载回收站失败:', error)
    } finally {
      trashPageInFlight = false
    }
  }

  const loadMoreTrash = (): void => {
    void loadTrashPage(false)
  }

  // ── 分页化阶段 2：收藏 / 文件夹视图窗口取数（与回收站试点同模式）──
  // 回滚开关：localStorage 置 'leaf:use-paged-favorites' / 'leaf:use-paged-folder'
  // = '0' 即恢复全量路径。folderPhotos/favoritesPhotos 语义不变（已加载窗口）。
  const PAGED_FAVORITES_KEY = 'leaf:use-paged-favorites'
  const PAGED_FOLDER_KEY = 'leaf:use-paged-folder'
  const FAVORITES_PAGE_SIZE = 200
  const FOLDER_PAGE_SIZE = 200
  const favoritesCursor = ref<string | null>(null)
  const favoritesHasMore = ref(false)
  let favoritesPageInFlight = false
  /** 在飞期间又来了 reset（收藏/取消收藏后刷新）：记下待重置，本轮落地后重取 */
  let favoritesPendingReset = false
  const folderCursor = ref<string | null>(null)
  const folderHasMore = ref(false)
  let folderPageInFlight = false
  /** 在飞期间又来了 reset（如「显示子文件夹内容」开关翻转）：记下待重置，
   *  本轮响应落地后重取——直接 return 会把翻转后的第一页丢掉（loadMainPage 同款守卫） */
  let folderPendingReset = false
  /** 当前分页文件夹（refreshFolderPhotos 记录；loadMore 复用） */
  let pagedFolderId: string | null = null
  /**
   * 文件夹拍平 scope（「显示子文件夹内容」，D-012）：
   * null = 直属语义（view:'folder' 的 folder_id = ?）；非空 = 根 ∪ 全部后代 id 集
   * （由 usePhotoFilters 的 descendantFolderIds 算好经 setFolderPageScope 注入，
   * 取数改走 view:'all' + filters.folderIds IN 下推，keyset 分页照旧——大库安全）。
   * 值只在分页/取数瞬间被读，不参与响应式。
   */
  let pagedFolderScopeIds: string[] | null = null

  function setFolderPageScope(ids: string[] | null): void {
    pagedFolderScopeIds = ids
  }

  /**
   * 拍平取数的 spec 合并：scope（根∪后代）与用户维度 spec 里的 folderIds（文件夹筛选）
   * 同占一个 SQL 字段，只能下发一份 IN——按客户端语义（池限定 AND 文件夹筛选）取交集。
   * 'none'（未分类）与真实 id 集恒为空交集，直接丢弃；「every 逻辑 + none+具体夹」
   * 这类组合的精度差异在直属模式同样存在，不在本路径单追。
   */
  function mergeFolderScopeFilters(
    spec: SmartAlbumRules | undefined,
    scope: readonly string[]
  ): SmartAlbumRules {
    const userFids = spec?.folderIds
    if (!userFids || userFids.length === 0) return { ...(spec ?? {}), folderIds: [...scope] }
    const real = new Set(userFids.filter((id) => id !== 'none'))
    return { ...(spec ?? {}), folderIds: scope.filter((id) => real.has(id)) }
  }

  function usePagedFavorites(): boolean {
    if (hasClientOnlyFilter?.()) return false
    try {
      return localStorage.getItem(PAGED_FAVORITES_KEY) !== '0'
    } catch {
      return true
    }
  }

  function usePagedFolder(): boolean {
    if (hasClientOnlyFilter?.()) return false
    try {
      return localStorage.getItem(PAGED_FOLDER_KEY) !== '0'
    } catch {
      return true
    }
  }

  const loadFavoritesPage = async (reset: boolean): Promise<void> => {
    if (favoritesPageInFlight) {
      if (reset) favoritesPendingReset = true
      return
    }
    if (!reset && !favoritesHasMore.value) return
    favoritesPageInFlight = true
    try {
      let doReset = reset
      for (;;) {
        favoritesPendingReset = false
        const page = await window.api.photos.getPage({
          view: 'favorites',
          sort: 'imported_at',
          desc: true,
          cursor: doReset ? undefined : (favoritesCursor.value ?? undefined),
          limit: FAVORITES_PAGE_SIZE
        })
        if (favoritesPendingReset) {
          doReset = true
          continue
        }
        favoritesPhotos.value = doReset ? page.items : [...favoritesPhotos.value, ...page.items]
        favoritesCursor.value = page.nextCursor
        favoritesHasMore.value = page.nextCursor !== null
        // M3：收藏窗口落地即刷新标注数
        void refreshAnnotationCounts(page.items.map((p) => p.id))
        break
      }
    } catch (error) {
      console.error('加载收藏失败:', error)
    } finally {
      favoritesPageInFlight = false
    }
  }

  const loadMoreFavorites = (): void => {
    if (!usePagedFavorites()) return
    void loadFavoritesPage(false)
  }

  const loadFolderPage = async (reset: boolean): Promise<void> => {
    if (folderPageInFlight) {
      // 在飞期间又来了 reset（开关翻转/筛选变化）：记下待重置，本轮落地后重取
      if (reset) folderPendingReset = true
      return
    }
    if (!pagedFolderId) return
    if (!reset && !folderHasMore.value) return
    folderPageInFlight = true
    try {
      let doReset = reset
      for (;;) {
        folderPendingReset = false
        // 「显示子文件夹内容」开启（D-012 拍平）：走 view:'all' 基线 + scope folderIds IN 下推，
        // keyset 分页照旧（大库安全）；关闭保持直属语义（view:'folder' 的 folder_id = ?）。
        // 两条路径都把维度 spec 一并下推——displaySections 的分页分支据此跳过窗口内 matchAll
        // （该注释自阶段 3 起就写明「已下推」，此处补齐真实传参）。
        const scope = pagedFolderScopeIds
        const page = await window.api.photos.getPage(
          scope && scope.length > 0
            ? {
                view: 'all',
                filters: mergeFolderScopeFilters(getPagedFilters(), scope),
                sort: 'imported_at',
                desc: true,
                cursor: doReset ? undefined : (folderCursor.value ?? undefined),
                limit: FOLDER_PAGE_SIZE
              }
            : {
                view: 'folder',
                folderId: pagedFolderId,
                filters: getPagedFilters(),
                sort: 'imported_at',
                desc: true,
                cursor: doReset ? undefined : (folderCursor.value ?? undefined),
                limit: FOLDER_PAGE_SIZE
              }
        )
        if (folderPendingReset) {
          doReset = true
          continue
        }
        folderPhotos.value = doReset ? page.items : [...folderPhotos.value, ...page.items]
        folderCursor.value = page.nextCursor
        folderHasMore.value = page.nextCursor !== null
        // M3：文件夹窗口落地即刷新标注数
        void refreshAnnotationCounts(page.items.map((p) => p.id))
        break
      }
    } catch (error) {
      console.error('加载文件夹失败:', error)
    } finally {
      folderPageInFlight = false
    }
  }

  const loadMoreFolder = (): void => {
    if (!usePagedFolder()) return
    void loadFolderPage(false)
  }

  return {
    usePagedTrash,
    usePagedFavorites,
    usePagedFolder,
    loadTrashPage,
    loadMoreTrash,
    trashHasMore,
    loadFavoritesPage,
    loadMoreFavorites,
    favoritesHasMore,
    loadFolderPage,
    loadMoreFolder,
    folderHasMore,
    setFolderPageScope,
    getPagedFolderId: () => pagedFolderId,
    setPagedFolderId: (id: string | null): void => {
      pagedFolderId = id
    },
    getPagedFolderScopeIds: () => pagedFolderScopeIds
  }
}
