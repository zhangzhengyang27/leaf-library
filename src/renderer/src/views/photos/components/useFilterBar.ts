/**
 * FilterBar 逻辑层（从组件拆出）：维度池固定/排序、各维度面板计数与包含/排除切换、
 * 保存筛选/场景应用、语义与以图搜图入口。状态随活动视图（useLibraryTabs），组件不持有本地筛选状态。
 */
/**
 * FilterBar · 素材库筛选条（D-011 Eagle 布局；二十六轮全面对齐 Eagle 实测筛选维度）
 *
 * 固定维度（图钉 + 池拖拽序）= 「图标+文字」chip，点击锚定弹出面板：
 * - 多选面板（标签/文件夹/形状/评分/格式）：左键包含 / 右键排除（红色划线态）/ ESC 关闭，
 *   选择后面板保持打开，每行右侧实时计数（基于当前视图候选池）；
 * - 单值面板（尺寸/大小/时长/添加日期/修改日期）：预设行带计数 + 自定义输入；
 * - 关键词面板（注释/链接）：输入即筛选；
 * - AI 维度（以图找图/语义搜索）：固定后为动作 chip，触发对应搜索模式。
 * 生效态（Eagle 实测）：chip 显示摘要 token（排除为「-png」负向形态）、
 * 行尾出现 保存筛选/锁定筛选/清除全部 三图标。
 * 状态全部随活动视图（useLibraryTabs），组件不持有本地筛选状态。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import { useLibraryTabs, type OrientationValue } from '@renderer/stores/libraryTabs'
import { getFontInstallState } from '@renderer/stores/fontInstallStatus'
import {
  createFilterBarCounts,
  TIME_PRESET_KEYS,
  TIME_PRESET_LABEL,
  SIZE_PRESETS,
  DURATION_PRESETS,
  type TimePresetKey
} from './filterBarCounts'
import { isDimensionActive, clearDimensionFilters } from './filterBarDimensions'
import {
  ORIENTATIONS,
  SHAPE_LABEL,
  RATIO_PRESETS,
  RATING_OPTIONS,
  arrayRowState,
  ratingLabel,
  type RowState
} from './filterBarModel'
import type { SmartAlbumRules } from '../../../types/photo'
import { buildFiltersSpec } from '../composables/usePhotoFilterSpec'
import { rulesToFilters } from '../composables/rulesToFilters'
import { saveSearchScopes } from '../constants/searchScopes'
import { useSemanticSearch } from '../constants/semanticSearch'
import { useLibraryUI } from '@composables/useLibraryUI'
import SavedFiltersPopover from './SavedFiltersPopover.vue'
import WorkspaceScenesPopover from './WorkspaceScenesPopover.vue'
import type { WorkspaceScene } from '../constants/workspaceScenes'
import {
  DIMENSION_LABEL,
  ensurePinned,
  loadDimensionOrder,
  loadPinnedDimensions,
  reorderDimension,
  savePinnedDimensions,
  type DimensionId
} from '../constants/filterDimensions'
import {
  extOfFile,
  ratioMatches,
  matchImportTimePreset,
  RESOLUTION_MIN,
  shapeOf,
  usePhotoFilters
} from '../composables/usePhotoFilters'
import { useToast } from '@composables/useToast'
import { usePhotoSearch } from '../composables/usePhotoSearch'
import DimensionPoolPopover from '@components/shell/DimensionPoolPopover.vue'
import DimensionChip from './DimensionChip.vue'
import OptionRow from './OptionRow.vue'
import FilterHintBar from './FilterHintBar.vue'
import ColorPickerPanel from './ColorPickerPanel.vue'
import TagsFilterPanel from './TagsFilterPanel.vue'
import FoldersFilterPanel from './FoldersFilterPanel.vue'
import { usePhotoActions } from '../composables/usePhotoActions'
import { useDuplicateScan } from '../composables/useDuplicateScan'

export function useFilterBar() {
  const tabs = useLibraryTabs()
  const actions = usePhotoActions()
  const filters = usePhotoFilters()
  const semantic = useSemanticSearch()
  const photoSearch = usePhotoSearch()
  const scan = useDuplicateScan()

  const tab = computed(() => tabs.active)
  /** 顶层 ref 才会在模板里自动解包；直接写 semantic.enabled 拿到的是 Ref 对象，恒真 */
  const semanticEnabled = semantic.enabled
  const pool = filters.currentPool
  const showKindChips = computed(() => filters.showFilters.value && tab.value.view !== 'map')

  /** 文件夹/智能夹上下文操作（原筛选条内联按钮） */
  const showFolderActions = computed(() => !!filters.activeFolder.value)
  const showSmartActions = computed(() => !!filters.activeSmartAlbum.value)

  function editActiveSmart(): void {
    if (filters.activeSmartAlbum.value) actions.openSmartAlbumModal(filters.activeSmartAlbum.value)
  }

  function deleteActiveSmart(): void {
    if (filters.activeSmartAlbum.value) actions.deleteSmartAlbumById(filters.activeSmartAlbum.value)
  }

  function deleteActiveFolder(): void {
    const folder = filters.activeFolder.value
    if (folder) actions.deleteFolderById(folder.id, folder.name)
  }

  // ── D-012 / 二十六轮：维度池（图钉固定 + 拖拽排序，单源 localStorage） ──

  const pinned = ref<DimensionId[]>(loadPinnedDimensions())
  const dimOrder = ref<DimensionId[]>(loadDimensionOrder())
  /** 筛选行渲染序 = 维度顺序 ∩ 已固定（Eagle 池拖拽决定顺序） */
  const pinnedOrdered = computed(() => dimOrder.value.filter((id) => pinned.value.includes(id)))

  /** 筛选行可见性（D-012 修复轮）：默认隐藏，固定/点行时 ensure 展开——
   *  否则 chip 落在一个 display:none 的行里，用户视角就是「固定了没反应」 */
  const { ensureFilterBarVisible } = useLibraryUI()

  /** 已固定维度 chip 实例（openDimension 用 show() 锚定开面板；卸载的 chip 置空） */
  type ChipInstance = InstanceType<typeof DimensionChip>
  const chipEls: Partial<Record<DimensionId, ChipInstance>> = {}
  function setChipRef(id: DimensionId) {
    return (el: unknown) => {
      chipEls[id] = (el as ChipInstance | null) ?? undefined
    }
  }
  /** 无取值面板的动作 chip（AI 维度）：点行只固定，show() 对它们无意义 */
  const PANEL_LESS_DIMS = new Set<DimensionId>(['aiImage', 'aiSemantic'])

  /** 九轮：⌘⇧T 打开标签筛选弹层（Eagle open.tagfilter）——走 chipEls 统一实例表 */
  function openTagFilter(): void {
    chipEls['tags']?.show()
  }

  function togglePin(id: DimensionId): void {
    const adding = !pinned.value.includes(id)
    pinned.value = adding ? ensurePinned(pinned.value, id) : pinned.value.filter((d) => d !== id)
    savePinnedDimensions([...pinned.value])
    // 固定必须立即可见：筛选行藏着时 chip 会落进看不见的行（「固定没反应」的根因）
    if (adding) ensureFilterBarVisible()
    window.dispatchEvent(new CustomEvent('leaf:dimensions-changed'))
  }

  /**
   * Eagle 点行语义（D-012 修复轮）：点维度行 = 「用这个筛选」——固定如未固定、
   * 展开筛选行、立即弹出该维度取值面板。图钉路径（togglePin）仍是纯开关。
   */
  async function openDimension(id: DimensionId): Promise<void> {
    const next = ensurePinned(pinned.value, id)
    if (next !== pinned.value) {
      pinned.value = next
      savePinnedDimensions([...pinned.value])
      window.dispatchEvent(new CustomEvent('leaf:dimensions-changed'))
    }
    ensureFilterBarVisible()
    if (PANEL_LESS_DIMS.has(id)) return
    // 刚固定的 chip 要等下一轮渲染才挂载，之后才能锚定 show()
    await nextTick()
    chipEls[id]?.show()
  }

  /** TitleBar 漏斗点行的跨组件转发（池弹层两处宿主共用同一套语义） */
  function onOpenPanelEvent(e: Event): void {
    const id = (e as CustomEvent<DimensionId>).detail
    if (typeof id === 'string') void openDimension(id)
  }

  /** 池内拖拽排序（DimensionPoolPopover 转发；TitleBar 同步经 window 事件） */
  function onReorder(from: DimensionId, to: DimensionId): void {
    dimOrder.value = reorderDimension(from, to)
    window.dispatchEvent(new CustomEvent('leaf:dimensions-changed'))
  }

  /** TitleBar 维度池与本组件图钉/顺序同步（同一 localStorage 单源） */
  function onDimsChanged(): void {
    pinned.value = loadPinnedDimensions()
    dimOrder.value = loadDimensionOrder()
  }
  onMounted(() => {
    window.addEventListener('leaf:dimensions-changed', onDimsChanged)
    window.addEventListener('leaf:dimension-open-panel', onOpenPanelEvent)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('leaf:dimensions-changed', onDimsChanged)
    window.removeEventListener('leaf:dimension-open-panel', onOpenPanelEvent)
  })

  // ── 多选维度：行三态 + 包含/排除切换（左键包含 / 右键排除，Eagle 弹层语义） ──

  function toggleIn(list: string[], key: string, opposite: string[]): void {
    const i = list.indexOf(key)
    if (i >= 0) list.splice(i, 1)
    else list.push(key)
    const j = opposite.indexOf(key)
    if (j >= 0) opposite.splice(j, 1)
    tabs.persist()
  }

  // ── 形状维度（多选 + 比例 + 自定） ──

  const customW = ref<number | null>(null)
  const customH = ref<number | null>(null)
  /** 审查 M10：输入有效时始终应用输入值（含预设激活时直接覆盖），输入为空才作清除 */
  function applyCustomRatio(): void {
    const w = customW.value
    const h = customH.value
    if (w && h && w > 0 && h > 0) {
      tab.value.ratioFilter = [w, h]
    } else {
      tab.value.ratioFilter = null
    }
    tabs.persist()
  }
  function isRatioActive(ratio: [number, number]): boolean {
    const r = tab.value.ratioFilter
    return !!r && r[0] === ratio[0] && r[1] === ratio[1]
  }
  function toggleRatioPreset(ratio: [number, number]): void {
    tab.value.ratioFilter = isRatioActive(ratio) ? null : ratio
    tabs.persist()
  }
  function ratioVisible(label: string): boolean {
    return (
      (ratioCounts.value[label] ?? 0) > 0 ||
      RATIO_PRESETS.some((p) => p.label === label && isRatioActive(p.ratio))
    )
  }

  function shapeRowState(key: OrientationValue): RowState {
    return arrayRowState(tab.value.shapeInclude, tab.value.shapeExclude, key)
  }
  function toggleShapeInclude(key: OrientationValue): void {
    toggleIn(tab.value.shapeInclude, key, tab.value.shapeExclude)
  }
  function toggleShapeExclude(key: OrientationValue): void {
    toggleIn(tab.value.shapeExclude, key, tab.value.shapeInclude)
  }

  // ── 评分维度（精确星级 + 尚未评分，Eagle 评分弹层形态：星级行在前、「尚未评分」最后） ──

  function ratingRowState(r: number): RowState {
    if (tab.value.ratingInclude.includes(r)) return 'include'
    if (tab.value.ratingExclude.includes(r)) return 'exclude'
    return 'off'
  }
  function toggleNumIn(list: number[], key: number, opposite: number[]): void {
    const i = list.indexOf(key)
    if (i >= 0) list.splice(i, 1)
    else list.push(key)
    const j = opposite.indexOf(key)
    if (j >= 0) opposite.splice(j, 1)
    tabs.persist()
  }
  function toggleRatingInclude(r: number): void {
    toggleNumIn(tab.value.ratingInclude, r, tab.value.ratingExclude)
  }
  function toggleRatingExclude(r: number): void {
    toggleNumIn(tab.value.ratingExclude, r, tab.value.ratingInclude)
  }

  // ── 格式维度（多选 + 面板内搜索） ──

  const formatSearch = ref('')
  const visibleFormats = computed(() => {
    const q = formatSearch.value.trim().toLowerCase()
    if (!q) return filters.availableFormats.value
    return filters.availableFormats.value.filter((f) => f.toLowerCase().includes(q))
  })
  function formatRowState(f: string): RowState {
    return arrayRowState(tab.value.formatInclude, tab.value.formatExclude, f)
  }
  function toggleFormatInclude(f: string): void {
    toggleIn(tab.value.formatInclude, f, tab.value.formatExclude)
  }
  function toggleFormatExclude(f: string): void {
    toggleIn(tab.value.formatExclude, f, tab.value.formatInclude)
  }

  const {
    formatCounts,
    ratingCounts,
    shapeCounts,
    ratioCounts,
    resolutionCounts,
    timeCounts,
    sizeCounts,
    durationCounts,
    modCounts,
    dayStart,
    MOD_PRESETS
  } = createFilterBarCounts({ pool, tab })

  // ── 单值维度取值 ──

  function clearResolution(close: () => void): void {
    tab.value.resolutionFilter = ''
    tabs.persist()
    close()
  }
  function pickResolution(v: '1k' | '2k' | '4k', close: () => void): void {
    tab.value.resolutionFilter = tab.value.resolutionFilter === v ? '' : v
    tabs.persist()
    close()
  }
  function clearTime(close: () => void): void {
    tab.value.timeFilter = ''
    tabs.persist()
    close()
  }
  function pickTime(t: TimePresetKey, close: () => void): void {
    tab.value.timeFilter = tab.value.timeFilter === t ? '' : t
    tabs.persist()
    close()
  }
  function clearSize(close: () => void): void {
    tab.value.sizeRange = null
    tabs.persist()
    close()
  }
  const sizeKey = computed(() => {
    const r = tab.value.sizeRange
    if (!r) return ''
    const hit = SIZE_PRESETS.find((p) => p.range[0] === r[0] && p.range[1] === r[1])
    return hit ? hit.key : 'custom'
  })
  function pickSize(key: string, close: () => void): void {
    if (tab.value.sizeRange && sizeKey.value === key) {
      tab.value.sizeRange = null
    } else {
      const hit = SIZE_PRESETS.find((p) => p.key === key)
      tab.value.sizeRange = hit ? hit.range : null
    }
    tabs.persist()
    close()
  }
  const minKb = computed(() => Math.round((tab.value.sizeRange?.[0] ?? 0) / 1024))
  const maxKb = computed(() => Math.round((tab.value.sizeRange?.[1] ?? 0) / 1024))
  function onMinKb(v: number | null): void {
    const kb = v ?? 0
    tab.value.sizeRange = [kb * 1024, tab.value.sizeRange?.[1] ?? 0]
    tabs.persist()
  }
  function onMaxKb(v: number | null): void {
    const kb = v ?? 0
    tab.value.sizeRange = [tab.value.sizeRange?.[0] ?? 0, kb * 1024]
    tabs.persist()
  }
  function clearDuration(close: () => void): void {
    tab.value.durationRange = null
    tabs.persist()
    close()
  }
  const durationKey = computed(() => {
    const r = tab.value.durationRange
    if (!r) return ''
    const hit = DURATION_PRESETS.find((p) => p.range[0] === r[0] && p.range[1] === r[1])
    return hit ? hit.key : 'custom'
  })
  function pickDuration(key: string, close: () => void): void {
    if (tab.value.durationRange && durationKey.value === key) {
      tab.value.durationRange = null
    } else {
      const hit = DURATION_PRESETS.find((p) => p.key === key)
      tab.value.durationRange = hit ? hit.range : null
    }
    tabs.persist()
    close()
  }
  function toDateInput(ms: number | null): string {
    if (!ms) return ''
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  function onFromDate(v: string): void {
    const ms = v ? new Date(v).getTime() : 0
    tab.value.customTime = [ms, tab.value.customTime?.[1] ?? 0]
    tabs.persist()
  }
  function onToDate(v: string): void {
    const ms = v ? new Date(v).getTime() + 86_399_000 : 0
    tab.value.customTime = [tab.value.customTime?.[0] ?? 0, ms]
    tabs.persist()
  }
  function clearCustomTime(): void {
    tab.value.customTime = null
    tabs.persist()
  }
  function clearModified(close: () => void): void {
    tab.value.modifiedTimeRange = null
    tabs.persist()
    close()
  }
  function onModFrom(v: string): void {
    const ms = v ? new Date(v).getTime() : 0
    tab.value.modifiedTimeRange = [ms, tab.value.modifiedTimeRange?.[1] ?? 0]
    tabs.persist()
  }
  function onModTo(v: string): void {
    const ms = v ? new Date(v).getTime() + 86_399_000 : 0
    tab.value.modifiedTimeRange = [tab.value.modifiedTimeRange?.[0] ?? 0, ms]
    tabs.persist()
  }
  const modKey = computed(() => {
    const r = tab.value.modifiedTimeRange
    if (!r) return ''
    const hit = MOD_PRESETS.value.find((p) => p.from === r[0])
    return hit ? hit.key : 'custom'
  })
  function pickMod(key: string, close: () => void): void {
    if (tab.value.modifiedTimeRange && modKey.value === key) {
      tab.value.modifiedTimeRange = null
    } else {
      const hit = MOD_PRESETS.value.find((p) => p.key === key)
      tab.value.modifiedTimeRange = hit ? [hit.from, 0] : null
    }
    tabs.persist()
    close()
  }
  function clearNoteKeyword(): void {
    tab.value.noteKeyword = ''
    tabs.persist()
  }

  // ── M4 标注维（有/无标注两档，Eagle「标注」维） ──

  const annotationCounts = computed<{ any: number; none: number }>(() => {
    let any = 0
    let none = 0
    for (const p of pool.value) {
      const has = filters.annotationHas(p)
      if (has === true) any++
      else if (has === false) none++
    }
    return { any, none }
  })
  function clearAnnotation(close: () => void): void {
    tab.value.annotationFilter = ''
    tabs.persist()
    close()
  }
  function pickAnnotation(v: 'any' | 'none', close: () => void): void {
    tab.value.annotationFilter = tab.value.annotationFilter === v ? '' : v
    tabs.persist()
    close()
  }

  // ── 字体状态维（已安装/未安装两档；客户端比对系统字体库，共享缓存） ──

  const fontInstalledCounts = computed<{ installed: number; notInstalled: number }>(() => {
    let installed = 0
    let notInstalled = 0
    for (const p of pool.value) {
      if (p.kind !== 'font') continue
      const state = getFontInstallState(p.id)
      if (state === 'installed') installed++
      else if (state === 'not-installed') notInstalled++
    }
    return { installed, notInstalled }
  })
  function clearFontInstalled(close: () => void): void {
    tab.value.fontInstalledFilter = ''
    tabs.persist()
    close()
  }
  function pickFontInstalled(v: 'installed' | 'notInstalled', close: () => void): void {
    tab.value.fontInstalledFilter = tab.value.fontInstalledFilter === v ? '' : v
    tabs.persist()
    close()
  }
  function clearUrlKeyword(): void {
    tab.value.urlKeyword = ''
    tabs.persist()
  }
  /**
   * 语义维度 chip：与 TitleBar 的语义搜索开关同一状态源
   * （constants/semanticSearch 的模块级 enabled 单例，localStorage 持久），
   * 不发明第二个开关。翻档后要重跑当前查询——只改状态不重跑，
   * 上一档的结果会被当成这一档的（TitleBar onSemanticToggle 同款联动）。
   */
  async function toggleSemanticSearch(): Promise<void> {
    await semantic.toggle()
    const q = tab.value.searchKeyword.trim()
    if (q !== '') photoSearch.handleSearch(q)
  }

  // ── 生效态（Eagle：负向 token + 行尾 保存/锁定/清除；漏斗蓝点判定源在 filters） ──

  const hasFilters = filters.hasDimensionFilters

  /** chip 摘要 token：包含值直排，仅排除时用「-」前缀（Eagle「-png」形态） */
  const formatToken = computed(() => {
    const inc = tab.value.formatInclude
    const ex = tab.value.formatExclude
    if (inc.length > 0) return inc.join('/')
    if (ex.length > 0) return `-${ex.join('/')}`
    return undefined
  })
  const shapeToken = computed(() => {
    const inc = tab.value.shapeInclude
    const ex = tab.value.shapeExclude
    if (inc.length > 0) return inc.map((v) => SHAPE_LABEL[v]).join('/')
    if (ex.length > 0) return `-${ex.map((v) => SHAPE_LABEL[v]).join('/')}`
    return undefined
  })
  const ratingToken = computed(() => {
    const inc = tab.value.ratingInclude
    const ex = tab.value.ratingExclude
    const fmt = (r: number): string => (r === 0 ? '未评分' : `${r}★`)
    if (inc.length > 0) return inc.map(fmt).join('/')
    if (ex.length > 0) return `-${ex.map(fmt).join('/')}`
    return undefined
  })
  const tagsToken = computed(() => {
    const t = tab.value
    const parts: string[] = []
    if (t.tagFilter.length > 0) parts.push(t.tagFilter.join('/'))
    if (t.untaggedOnly) parts.push('未标签')
    if (parts.length > 0) return parts.join('+')
    if (t.tagExclude.length > 0) return `-${t.tagExclude.join('/')}`
    return undefined
  })
  const foldersToken = computed(() => {
    const t = tab.value
    // 审查 M11：任意数量都给摘要，避免选中 1-2 个文件夹时 chip 无生效提示
    if (t.folderFilterIds.length > 0) return `${t.folderFilterIds.length} 项`
    if (t.folderExcludeIds.length > 0) return `-${t.folderExcludeIds.length} 项`
    return undefined
  })
  const fontInstalledToken = computed(() => {
    if (tab.value.fontInstalledFilter === 'installed') return '已安装'
    if (tab.value.fontInstalledFilter === 'notInstalled') return '未安装'
    return undefined
  })

  /** 二十六轮：保存筛选为智能文件夹（Eagle ic-filter-saved）。
   * 二十九轮 G3：改走 buildFiltersSpec() 单一映射源。此前这里手抄了一份映射，
   * 把「未标签/排除标签/排除评分/排除格式/排除文件夹/排除关键词/形状/比例/尺寸」
   * 全算成"规则表达不了"，而 buildSmartAlbumWhere 早就支持这些谓词——
   * 用户照 toast 提示以为丢了条件，实际是这里没写。搜索词里只有"语义档那条"带得过去
   * （存成 semanticQuery，编辑器有对应输入框），关键词档仍然单独播报。 */
  function saveAsSmartAlbum(): void {
    const rules = buildFiltersSpec()
    const unmapped: string[] = []
    const kw = tab.value.searchKeyword.trim()
    // 语义档下这条查询本来就是"按画面内容"的意思，能原样存成 semanticQuery；
    // 关键词那一档仍然带不过去（编辑器没有它的位置，硬塞会在下次编辑时静默消失）
    if (kw && semantic.enabled.value && semantic.state.value.ranQuery === kw) {
      rules.semanticQuery = kw
    } else if (kw) {
      unmapped.push('搜索关键词')
    }
    if (tab.value.fontInstalledFilter) unmapped.push('字体状态')
    if (Object.keys(rules).length === 0) {
      useToast().info(
        unmapped.length > 0
          ? `当前筛选条件（${unmapped.join('、')}）不支持保存为智能文件夹`
          : '当前没有可保存的筛选条件'
      )
      return
    }
    if (unmapped.length > 0) {
      useToast().info(`以下筛选条件不会带入智能文件夹：${unmapped.join('、')}`)
    }
    actions.openSmartAlbumModal(null, rules)
  }

  /**
   * 应用筛选预设：先清一遍维度筛选，再把规则摊回 chip。
   * 不清就会和上一个视图遗留的筛选叠加成 AND——用户按的是预设，看到的是混合结果。
   * 表达不了的项（如按 id 存的标签）明确播报，不静默丢。
   */
  function applySavedFilterRules(rules: SmartAlbumRules): void {
    const { fields, scopes, unsupported } = rulesToFilters(rules)
    tabs.clearDimensionFilters()
    Object.assign(tabs.active, fields)
    if (!('searchKeyword' in fields)) tabs.active.searchKeyword = ''
    if (scopes) saveSearchScopes(scopes)
    tabs.persist()
    if (unsupported.length > 0) {
      useToast().info(
        `预设里有 ${unsupported.length} 项没法在筛选行显示：${unsupported.join('、')}`
      )
    }
  }

  /** A-07：应用工作区场景 = 视图 + 布局 + 排序 + 筛选一次恢复 */
  function applyWorkspaceScene(scene: WorkspaceScene): void {
    tabs.setView(scene.view, scene.title, { history: true })
    tabs.active.layout = scene.layout
    tabs.active.sortBy = scene.sortBy
    applySavedFilterRules(scene.rules)
    useToast().success(`已切换到场景「${scene.name}」`)
  }

  // ── 未固定但已激活的维度 → chips 提示 + 一键清除（对齐 Eagle 行为） ──

  const unpinnedActive = computed<DimensionId[]>(() => {
    return dimOrder.value.filter(
      (id) =>
        !pinned.value.includes(id) && id !== 'aiImage' && id !== 'aiSemantic' && isDimActive(id)
    )
  })

  function isDimActive(id: DimensionId): boolean {
    return isDimensionActive(tab.value, id)
  }

  function clearDim(id: DimensionId): void {
    clearDimensionFilters(tab.value, id)
    tabs.persist()
  }

  /** 标签/文件夹维度激活态（chip 描边用，含排除/未标签） */
  const isTagsActive = computed(
    () =>
      tab.value.tagFilter.length > 0 || tab.value.tagExclude.length > 0 || tab.value.untaggedOnly
  )
  const isFoldersActive = computed(
    () =>
      !!tab.value.folderFilter ||
      tab.value.folderFilterIds.length > 0 ||
      tab.value.folderExcludeIds.length > 0
  )

  // ── 筛选状态持久化（审查 P2-3）：任意筛选字段写入后防抖落盘 ──
  let persistTimer: number | undefined
  watch(
    tab,
    () => {
      window.clearTimeout(persistTimer)
      persistTimer = window.setTimeout(() => tabs.persist(), 250)
    },
    { deep: true }
  )

  return {
    DIMENSION_LABEL,
    DURATION_PRESETS,
    MOD_PRESETS,
    ORIENTATIONS,
    PANEL_LESS_DIMS,
    RATING_OPTIONS,
    RATIO_PRESETS,
    RESOLUTION_MIN,
    SHAPE_LABEL,
    SIZE_PRESETS,
    TIME_PRESET_KEYS,
    TIME_PRESET_LABEL,
    actions,
    annotationCounts,
    applyCustomRatio,
    applySavedFilterRules,
    applyWorkspaceScene,
    arrayRowState,
    buildFiltersSpec,
    chipEls,
    clearAnnotation,
    clearCustomTime,
    clearDim,
    clearDuration,
    clearFontInstalled,
    clearModified,
    clearNoteKeyword,
    clearResolution,
    clearSize,
    clearTime,
    clearUrlKeyword,
    customH,
    customW,
    dayStart,
    deleteActiveFolder,
    deleteActiveSmart,
    dimOrder,
    durationCounts,
    durationKey,
    editActiveSmart,
    ensureFilterBarVisible,
    filters,
    foldersToken,
    fontInstalledCounts,
    fontInstalledToken,
    formatCounts,
    formatRowState,
    formatSearch,
    formatToken,
    hasFilters,
    isDimActive,
    isFoldersActive,
    isRatioActive,
    isTagsActive,
    maxKb,
    minKb,
    modCounts,
    modKey,
    onDimsChanged,
    onFromDate,
    onMaxKb,
    onMinKb,
    onModFrom,
    onModTo,
    onOpenPanelEvent,
    onReorder,
    onToDate,
    openDimension,
    openTagFilter,
    persistTimer,
    photoSearch,
    pickAnnotation,
    pickDuration,
    pickFontInstalled,
    pickMod,
    pickResolution,
    pickSize,
    pickTime,
    pinned,
    pinnedOrdered,
    pool,
    ratingCounts,
    ratingLabel,
    ratingRowState,
    ratingToken,
    ratioCounts,
    ratioVisible,
    resolutionCounts,
    saveAsSmartAlbum,
    scan,
    semantic,
    semanticEnabled,
    setChipRef,
    shapeCounts,
    shapeRowState,
    shapeToken,
    showFolderActions,
    showKindChips,
    showSmartActions,
    sizeCounts,
    sizeKey,
    tab,
    tabs,
    tagsToken,
    timeCounts,
    toDateInput,
    toggleFormatExclude,
    toggleFormatInclude,
    toggleIn,
    toggleNumIn,
    togglePin,
    toggleRatingExclude,
    toggleRatingInclude,
    toggleRatioPreset,
    toggleSemanticSearch,
    toggleShapeExclude,
    toggleShapeInclude,
    unpinnedActive,
    visibleFormats
  }
}
