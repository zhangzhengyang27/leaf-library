/**
 * LibraryPanel 逻辑层（从 LibraryPanel.vue 拆出）：固定项/智能夹树/文件夹树、
 * 行内新建重命名、右键菜单、多资源库切换、拖拽落点与自动滚动。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDialogs } from '../composables/useDialogs'
import { useToast } from '@composables/useToast'
import { useContextMenu } from '@composables/useContextMenu'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { usePhotoData } from '../composables/usePhotoData'
import { usePhotoActions } from '../composables/usePhotoActions'
import { usePhotoImport } from '../composables/usePhotoImport'
import { useLibraryPanelMenus } from './useLibraryPanelMenus'
import { useLibraryPanelFolderOps } from './useLibraryPanelFolderOps'
import type { PhotoFolder } from '../../../types/photo'
import {
  SMART_EXPANDED_KEY,
  QUICK_KEY,
  EXPANDED_KEY,
  COLLAPSED_KEY,
  loadStringSet,
  toggleStoredSet,
  FOLDER_COLORS,
  FOLDER_ICON_EMOJIS,
  loadFolderSort,
  saveFolderSort,
  sortFolderList as sortFolderListWithMode,
  loadSidebarVis,
  buildSmartTree,
  buildFolderTree,
  type TreeItem,
  type FlatSmart,
  type FlatFolder,
  type FolderSortMode
} from './libraryPanelModel'

export function useLibraryPanel() {
  const router = useRouter()
  const route = useRoute()
  const menu = useContextMenu()
  const tabs = useLibraryTabs()
  const data = usePhotoData()
  const actions = usePhotoActions()
  // 侧栏文件夹行接外部拖入：与网格共用同一个导入漏斗（模块单例）
  const photoImport = usePhotoImport()

  // ── 固定项（三轮 G3：全部 / 未分类 / 未标签 / 最近使用 / 随机模式 / 标签管理 / 回收站；
  //    十五轮批6 补「最近使用」——Eagle 4.0 固定项实测，位于 未标签 与 随机模式 之间）──

  const fixedItems = computed<TreeItem[]>(() => [
    {
      key: 'all',
      view: 'all',
      title: '全部',
      icon: 'ic_all',
      count: data.sidebarCounts.value.all
    },
    {
      key: 'unsorted',
      view: 'unsorted',
      title: '未分类',
      icon: 'ic_tagUncategorized',
      count: data.unsortedPhotos.value.length
    },
    {
      key: 'untagged',
      view: 'untagged',
      title: '未标签',
      icon: 'ic_untaggeds',
      count: data.sidebarCounts.value.untagged
    },
    {
      key: 'recents',
      view: 'recents',
      title: '最近使用',
      icon: 'ic_clock',
      count: data.sidebarCounts.value.recentViewed
    },
    { key: 'random', view: 'random', title: '随机模式', icon: 'ic_random' },
    { key: 'tag-manager', view: '', title: '标签管理', icon: 'ic_tagAll' },
    {
      key: 'trash',
      view: 'trash',
      title: '回收站',
      icon: 'ic_trashbin',
      count: data.recycleCount.value
    }
  ])

  onMounted(() => {
    // 预拉固定入口数据（用于计数）
    void data.loadUnsorted()
    void data.loadRecent()
  })

  // ── 小节：智能文件夹（预置行 + 用户智能夹）/ 文件夹 ──

  // ── M4 嵌套智能夹（D-022）：照文件夹树范式（G7 逐行折叠 + 展开态持久化）──
  const expandedSmartIds = ref<Set<string>>(loadStringSet(SMART_EXPANDED_KEY))

  function toggleSmartExpand(id: string): void {
    expandedSmartIds.value = toggleStoredSet(SMART_EXPANDED_KEY, expandedSmartIds.value, id)
  }

  /** 智能夹树：按 parentId 递归拍平；仅展开的节点递归子级（Eagle 逐行折叠）。 */
  const flatSmartItems = computed<FlatSmart[]>(() =>
    buildSmartTree(data.smartAlbums.value, data.smartAlbumCounts.value, expandedSmartIds.value)
  )

  /** 二十四轮：Eagle 文件夹图标为统一灰蓝色（不再按名称派生彩虹色）；
   *  用户在右键菜单设置的颜色（f.color）优先 */
  const EAGLE_FOLDER_COLOR = '#64748b'

  // ── 二十四轮：快速访问（Eagle 右键「添加至"快速访问"」，localStorage 收藏文件夹 id）──
  const quickAccessIds = ref<Set<string>>(loadStringSet(QUICK_KEY))
  function toggleQuickAccess(fid: string): void {
    quickAccessIds.value = toggleStoredSet(QUICK_KEY, quickAccessIds.value, fid)
  }

  /** 快速访问分组行（指向 folder 视图，星形图标） */
  const quickItems = computed<TreeItem[]>(() =>
    data.folders.value
      .filter((f) => quickAccessIds.value.has(f.id))
      .map((f) => ({
        key: `quick:${f.id}`,
        view: `folder:${f.id}`,
        title: f.name,
        icon: 'context-menu/ic-favorite-add',
        count: f.photoCount
      }))
  )

  // ── 二十四轮：文件夹排列（Eagle 右键「排列▸」；自定义 = 数据库顺序）──
  const folderSort = ref<FolderSortMode>(loadFolderSort())
  function setFolderSort(mode: FolderSortMode): void {
    folderSort.value = mode
    saveFolderSort(mode)
  }
  function sortFolderList(list: PhotoFolder[]): PhotoFolder[] {
    return sortFolderListWithMode(list, folderSort.value)
  }

  // ── G7 文件夹树：逐行折叠（展开态 localStorage 持久化；默认全部折叠，根级常驻）──
  const expandedFolderIds = ref<Set<string>>(loadStringSet(EXPANDED_KEY))

  function toggleFolderExpand(fid: string): void {
    expandedFolderIds.value = toggleStoredSet(EXPANDED_KEY, expandedFolderIds.value, fid)
  }

  /** 文件夹树：按 parentId 递归拍平；仅展开的节点递归子级（Eagle 逐行折叠）； */
  const flatFolders = computed<FlatFolder[]>(() =>
    buildFolderTree({
      folders: data.folders.value,
      expandedIds: expandedFolderIds.value,
      unlockedFolderIds: unlockedFolderIds.value,
      sortMode: folderSort.value
    })
  )

  const isActive = (view: string): boolean => tabs.activeView === view
  const inTagManager = computed(() => String(route.name || '') === 'tags')

  // ── 二十四轮：Eagle 式行内新建/重命名（无弹窗）──

  /** 当前正在行内重命名的文件夹 id（actions 单例共享；侧栏渲染编辑行） */
  const renamingFolderId = computed(() => actions.renamingFolderId.value)

  /** Eagle：新建后自动展开父链、跳入新文件夹视图，行进入编辑态 */
  watch(renamingFolderId, (fid) => {
    if (!fid) return
    const folder = data.folders.value.find((f) => f.id === fid)
    if (!folder) return
    if (folder.parentId) {
      const next = new Set(expandedFolderIds.value)
      let pid: string | null | undefined = folder.parentId
      const seen = new Set<string>()
      while (pid && !seen.has(pid)) {
        seen.add(pid)
        next.add(pid)
        pid = data.folders.value.find((f) => f.id === pid)?.parentId ?? null
      }
      expandedFolderIds.value = next
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
    }
    tabs.setView(`folder:${fid}`, folder.name)
    router.push('/photos').catch(() => {
      /* 已在图库 */
    })
  })

  function commitFolderRename(fid: string, value: string): void {
    void actions.commitFolderInlineRename(fid, value)
  }
  function cancelFolderRename(): void {
    actions.cancelFolderInlineRename()
  }

  function openItem(item: TreeItem): void {
    // 「标签管理」不是视图：打开标签管理页（Eagle 固定项）
    if (item.key === 'tag-manager') {
      openTagManager()
      return
    }
    // R4：带密码的文件夹需先解锁（本会话内记住）
    if (item.view.startsWith('folder:')) {
      const fid = item.view.slice(7)
      const folder = data.folders.value.find((f) => f.id === fid)
      if (folder?.hasPassword && !unlockedFolderIds.value.has(fid)) {
        requestPrompt({
          title: `「${folder.name}」已加密`,
          label: '输入文件夹密码',
          initialValue: '',
          confirmLabel: '解锁',
          onSubmit: async (pw) => {
            const ok = await window.api.photos.verifyFolderPassword(fid, pw)
            if (ok) {
              unlockedFolderIds.value.add(fid)
              tabs.setView(item.view, item.title)
              router.push('/photos').catch(() => {})
            } else {
              useToast().error('密码错误')
            }
          }
        })
        return
      }
    }
    tabs.setView(item.view, item.title)
    router.push('/photos').catch(() => {
      /* 已在图库 */
    })
  }

  /** 点击库名回「全部」已并入「全部」固定项（Eagle：库名行=切换菜单） */

  // ── 右键菜单 ──

  /** G10：文件夹右键对齐 Eagle（打开/在新窗口中打开/重命名/改变颜色/新建/删除；
   *  「在访达中显示」不实现——Leaf 文件夹为虚拟分组，无磁盘位置） */
  /** D19：Eagle 色板（存储 hex；空串=恢复自动色），以菜单色点行呈现（Eagle 同款） */
  function applyFolderColor(fid: string, hex: string | null): void {
    void window.api.photos
      .setFolderColor(fid, hex || null)
      .then(() => data.loadFolders())
      .catch((err: Error) => useToast().error('设置文件夹颜色失败', { description: err.message }))
  }

  /** 展开/收起：单个文件夹 */
  function toggleExpand(fid: string): void {
    toggleFolderExpand(fid)
  }
  /** 展开/收起同阶层（同级）文件夹 */
  function toggleSiblingExpand(fid: string): void {
    const folder = data.folders.value.find((f) => f.id === fid)
    const siblings = data.folders.value.filter(
      (f) => (f.parentId ?? null) === (folder?.parentId ?? null) && f.id !== fid
    )
    const allExpanded = siblings.every((f) => expandedFolderIds.value.has(f.id))
    const next = new Set(expandedFolderIds.value)
    for (const f of siblings) {
      if (allExpanded) next.delete(f.id)
      else next.add(f.id)
    }
    expandedFolderIds.value = next
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]))
    } catch {
      /* ignore */
    }
  }
  /** 展开/收起所有文件夹 */
  function toggleAllExpand(): void {
    if (expandedFolderIds.value.size > 0) {
      expandedFolderIds.value = new Set()
    } else {
      expandedFolderIds.value = new Set(data.folders.value.map((f) => f.id))
    }
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expandedFolderIds.value]))
    } catch {
      /* ignore */
    }
  }

  /** 「在父文件夹显示子文件夹内容」= 该文件夹的 includeSubfolders 视图覆盖 */
  function folderIncludesSubfolders(fid: string): boolean {
    const f = data.folders.value.find((x) => x.id === fid)
    if (!f?.viewDisplay) return false
    try {
      return (JSON.parse(f.viewDisplay) as Record<string, boolean>).includeSubfolders === true
    } catch {
      return false
    }
  }
  function toggleShowSubContent(fid: string): void {
    const f = data.folders.value.find((x) => x.id === fid)
    if (!f) return
    const display: Record<string, boolean> = {}
    if (f.viewDisplay) {
      try {
        Object.assign(display, JSON.parse(f.viewDisplay) as Record<string, boolean>)
      } catch {
        /* 容错 */
      }
    }
    display.includeSubfolders = !display.includeSubfolders
    void window.api.photos
      .setFolderViewSettings(fid, {
        layout: f.viewLayout ?? null,
        sort: f.viewSort ?? null,
        display: JSON.stringify(display)
      })
      .then(() => data.loadFolders())
      .catch((err: Error) => useToast().error('设置失败', { description: err.message }))
  }

  const {
    isDescendantFolder,
    moveFolder,
    cloneFolder,
    autoTagFolder,
    openAutoTagDialog,
    onAutoTagChanged,
    copyText,
    openTagManager
  } = useLibraryPanelFolderOps({ data, tabs, router })

  // ── D-013 分组折叠（localStorage 持久化，对齐 Eagle 侧栏组头折叠） ──
  const collapsedGroups = ref<Set<string>>(loadStringSet(COLLAPSED_KEY))

  function toggleGroup(id: string): void {
    collapsedGroups.value = toggleStoredSet(COLLAPSED_KEY, collapsedGroups.value, id)
  }

  /** D-013 侧栏底部筛选框：按名称过滤树行 */
  const sideFilter = ref('')
  function matchesFilter(name: string): boolean {
    const q = sideFilter.value.trim().toLowerCase()
    return !q || name.toLowerCase().includes(q)
  }

  // ── 十二轮：左栏可见性（设置页·左栏开关，localStorage） ──
  const sidebarVis = ref(loadSidebarVis())
  function vis(key: string): boolean {
    return sidebarVis.value[key] !== false
  }
  // 具名处理函数：匿名函数无法 removeEventListener（路由无 keep-alive，
  // photos ↔ settings 来回一趟就累积一个监听 + 组件闭包泄漏）
  function onSidebarVisibility(): void {
    sidebarVis.value = loadSidebarVis()
  }
  onMounted(() => window.addEventListener('leaf:sidebar-visibility', onSidebarVisibility))
  onMounted(() => {
    const off = window.api.libraries.onMergeProgress?.((p) => {
      mergeProgress.value = p
    })
    offMergeProgress = typeof off === 'function' ? off : null
  })
  onUnmounted(() => window.removeEventListener('leaf:sidebar-visibility', onSidebarVisibility))
  onUnmounted(() => {
    if (typeof offMergeProgress === 'function') offMergeProgress()
    offMergeProgress = null
    mergeProgress.value = null
  })

  // ── R4/R5：文件夹解锁会话缓存 + 封面/锁标记 ──
  const unlockedFolderIds = ref<Set<string>>(new Set())

  // ── D-013 多资源库切换 ──

  interface LibraryView {
    id: string
    name: string
    path: string
    legacy: boolean
    active: boolean
  }
  const { requestPrompt, requestConfirm } = useDialogs()
  const libraryList = ref<LibraryView[]>([])
  const activeLibraryName = ref('默认资源库')
  /** B-16：合并进度（按 100 条分块提交，主进程逐块推送） */
  interface MergeProgressView {
    phase: 'tags' | 'photos' | 'done'
    current: number
    total: number
    photosAdded: number
    photosSkipped: number
    tagsAdded: number
    cancelled?: boolean
    error?: string
  }
  const mergeProgress = ref<MergeProgressView | null>(null)
  let offMergeProgress: (() => void) | null = null
  /** A-05/A-06：库体检弹窗 */
  const healthOpen = ref(false)
  /** A-08：本地批量操作历史 */
  const historyOpen = ref(false)
  /** A-09：切库是 relaunch，先给一个可见的“正在切换”遮罩，避免点完像没反应 */
  const switchingTo = ref<string | null>(null)

  async function switchToLibrary(id: string, name: string): Promise<void> {
    if (switchingTo.value) return
    switchingTo.value = name
    // 让遮罩先画出来再 relaunch；250ms 不足以闪烁，但足够 paint 一帧
    await new Promise((resolve) => setTimeout(resolve, 350))
    try {
      await window.api.libraries.switchTo(id)
    } catch {
      switchingTo.value = null
    }
  }
  function openDuplicatesFromHealth(): void {
    window.dispatchEvent(new CustomEvent('leaf:open-duplicates'))
  }
  /** A-05：体检问题项直接落到结果池——首次点按创建/复用一个“体检 · xx”智能夹 */
  async function openSmartAlbumFromHealth(view: {
    missing?: boolean
    thumbFailed?: boolean
    thumbPending?: boolean
    vectorMissing?: boolean
    analysisFailed?: boolean
  }): Promise<void> {
    const labels: Array<[keyof typeof view, string]> = [
      ['missing', '断链素材'],
      ['thumbFailed', '缩略图失败'],
      ['thumbPending', '缩略图待生成'],
      ['vectorMissing', '未建向量'],
      ['analysisFailed', '分析失败']
    ]
    const hit = labels.find(([key]) => view[key])
    if (!hit) return
    const name = `体检 · ${hit[1]}`
    await data.loadSmartAlbums()
    const existing = data.smartAlbums.value.find((a) => a.name === name)
    if (existing) {
      tabs.setView(`smart:${existing.id}`, name)
      return
    }
    try {
      const album = await window.api.photos.createSmartAlbum(name, view)
      await data.loadSmartAlbums()
      tabs.setView(`smart:${album.id}`, name)
    } catch (err) {
      useToast().error('创建体检视图失败', { description: (err as Error).message })
    }
  }
  function cancelMerge(): void {
    void window.api.libraries.cancelMerge()
  }

  async function reloadLibraries(): Promise<void> {
    try {
      const res = await window.api.libraries.list()
      libraryList.value = res.libraries
      activeLibraryName.value = res.libraries.find((l) => l.active)?.name ?? '默认资源库'
      // A-09：视图/筛选按库恢复，切库 relaunch 后回到该库上次的视角
      const active = res.libraries.find((l) => l.active)
      if (active) tabs.setLibraryScope(active.id)
    } catch {
      /* ignore */
    }
  }
  void reloadLibraries()

  const dragOverKey = ref<string | null>(null)
  const dragOverKind = ref<'move' | 'copy' | 'forbidden' | null>(null)
  /** G-10：拖到侧栏上下边缘时自动滚动，避免长文件夹树必须松手再滚 */
  const treeScroll = ref<HTMLElement | null>(null)
  let autoScrollTimer = 0
  let autoScrollDir = 0

  function stopAutoScroll(): void {
    if (autoScrollTimer) window.clearInterval(autoScrollTimer)
    autoScrollTimer = 0
    autoScrollDir = 0
  }

  function updateAutoScroll(e: DragEvent): void {
    const el = treeScroll.value
    if (!el) {
      stopAutoScroll()
      return
    }
    const rect = el.getBoundingClientRect()
    const edge = Math.min(56, Math.max(28, rect.height * 0.12))
    autoScrollDir = e.clientY < rect.top + edge ? -1 : e.clientY > rect.bottom - edge ? 1 : 0
    if (!autoScrollDir) {
      stopAutoScroll()
      return
    }
    if (autoScrollTimer) return
    autoScrollTimer = window.setInterval(() => {
      const node = treeScroll.value
      if (!node || !autoScrollDir) {
        stopAutoScroll()
        return
      }
      node.scrollTop += autoScrollDir * 10
    }, 16)
  }

  function hasPhotoPayload(e: DragEvent): boolean {
    return e.dataTransfer?.types.includes('application/x-leaf-photos') === true
  }

  /** G-10：落点提示——库内拖动显示“移动到”，外部文件显示“复制到”，并同步系统光标 */
  function onRowDragOver(item: TreeItem, e: DragEvent): void {
    dragOverKey.value = item.key
    updateAutoScroll(e)
    if (hasPhotoPayload(e)) {
      dragOverKind.value = 'move'
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    } else if (e.dataTransfer?.types.includes('Files')) {
      dragOverKind.value = 'copy'
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    } else {
      // G-10：URL/文本等非素材载荷明确显示“不可放置”，并让系统光标显示禁止
      dragOverKind.value = 'forbidden'
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
    }
  }

  function clearDragOver(): void {
    dragOverKey.value = null
    dragOverKind.value = null
    stopAutoScroll()
  }

  /** G-10：拖拽中按 Esc 取消高亮（不吞事件，避免影响其他 Esc 行为） */
  function onDragEscape(e: KeyboardEvent): void {
    if (e.key === 'Escape' && dragOverKey.value) clearDragOver()
  }
  function onDragFinished(): void {
    clearDragOver()
  }
  onMounted(() => {
    window.addEventListener('keydown', onDragEscape, true)
    window.addEventListener('dragend', onDragFinished)
    window.addEventListener('drop', onDragFinished)
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', onDragEscape, true)
    window.removeEventListener('dragend', onDragFinished)
    window.removeEventListener('drop', onDragFinished)
    stopAutoScroll()
  })

  function onDrop(item: TreeItem, e: DragEvent): void {
    clearDragOver()
    if (!hasPhotoPayload(e) && !e.dataTransfer?.types.includes('Files')) {
      // G-10：URL/文本等不支持的载荷拦下，避免浏览器把当前页导航走
      e.preventDefault()
      return
    }
    if (!hasPhotoPayload(e)) {
      // 外部（Finder）拖入：落到哪一行就导入哪个文件夹（Eagle uploadFolderToSidebar(path, parent)）。
      // 必须 stopPropagation：否则 window 级 drop 会再导一遍，而且落点是「当前视图」不是这一行
      if (item.view.startsWith('folder:') && e.dataTransfer?.types.includes('Files')) {
        e.stopPropagation()
        void photoImport.dropFilesTo(e, item.key.slice(7))
      }
      return
    }
    e.preventDefault()
    const raw = e.dataTransfer?.getData('application/x-leaf-photos')
    if (!raw) return
    let ids: string[] = []
    try {
      ids = JSON.parse(raw) as string[]
    } catch {
      return
    }
    if (ids.length === 0) return
    if (item.view.startsWith('folder:')) {
      actions.addToFolder(item.key.slice(7), ids)
    }
  }

  const { openFolderMenu, openQuickMenu, openSmartMenu, openLibraryMenu, openTrashMenu } =
    useLibraryPanelMenus({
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
      openItem,
      openSmartAlbumFromHealth,
      openTagManager,
      photoImport,
      quickAccessIds,
      quickItems,
      reloadLibraries,
      renamingFolderId,
      requestConfirm,
      requestPrompt,
      route,
      router,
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
    })

  return {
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
  }
}
