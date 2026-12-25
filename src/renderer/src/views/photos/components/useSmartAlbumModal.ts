/**
 * SmartAlbumModal 表单状态与规则序列化（从组件拆出）：基础条件/更多条件/条件组/实时计数/保存。
 */
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useToast } from '@composables/useToast'
import { validateSmartAlbumRules, checkRegexPattern } from '@shared/smartAlbumRules'
import {
  OWNED_RULE_KEYS,
  RULE_LABEL,
  GROUP_RULE_DEFS,
  MAX_GROUPS,
  MAX_GROUP_ROWS,
  DEFAULT_ROW_KEY,
  rowDef,
  defaultValueFor,
  rowsFromGroupRules,
  serializeGroup,
  TAG_LOGICS,
  SHAPE_OPTIONS,
  RATING_OPTIONS,
  ratingOptionLabel,
  localDayMs,
  toDateInputValue,
  type GroupDraft
} from './smartAlbumDraft'
import {
  ALL_KINDS,
  FORMAT_FILTER_EXTENSIONS,
  KIND_LABELS,
  type AssetKind
} from '@shared/assetTypes'
import type { HueBucket } from '@utils/photoColor'
import type { SmartAlbum, SmartAlbumRules, TagSummary } from '../../../types/photo'
import { useSemanticSearch } from '../constants/semanticSearch'

export interface SmartAlbumModalProps {
  album?: SmartAlbum | null
  presetRules?: SmartAlbumRules | null
  availableTags: TagSummary[]
}

export interface SmartAlbumModalEmit {
  (e: 'close'): void
  (e: 'saved'): void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useSmartAlbumModal(props: SmartAlbumModalProps, emit: SmartAlbumModalEmit) {
  const groups = ref<GroupDraft[]>([])

  function addGroup(): void {
    if (groups.value.length < MAX_GROUPS)
      groups.value.push({ match: 'all', not: false, rows: [], extra: {} })
  }
  function removeGroup(index: number): void {
    groups.value.splice(index, 1)
  }
  function addRow(g: GroupDraft): void {
    if (g.rows.length < MAX_GROUP_ROWS) g.rows.push({ key: DEFAULT_ROW_KEY, value: '' })
  }
  /** 换键时值必须跟着键型重置，否则数字会串进文本框 */
  function onRowKeyChange(row: GroupDraft['rows'][number]): void {
    const def = rowDef(row.key)
    row.value = def ? defaultValueFor(def) : ''
  }

  // ── D-023 正则即时校验：顶层输入与组内正则行共用 checkRegexPattern 单源。
  //    非法正则行内报错并禁保存——不让一条查询期必炸的规则走进库 ──
  const topLevelRegexError = computed(() => {
    const p = nameRegex.value.trim()
    return p === '' ? null : checkRegexPattern(p)
  })
  function rowRegexError(row: GroupDraft['rows'][number]): string | null {
    return row.key === 'nameRegex' && typeof row.value === 'string' && row.value.trim() !== ''
      ? checkRegexPattern(row.value.trim())
      : null
  }
  const hasRegexError = computed(() => {
    if (topLevelRegexError.value) return true
    return groups.value.some((g) => g.rows.some((row) => rowRegexError(row) !== null))
  })

  const toast = useToast()

  // 「格式」候选值来自单一真源（此前是写死的 7 项图片表，视频/音频/字体/归档一律筛不到）
  const ALL_FORMATS = FORMAT_FILTER_EXTENSIONS

  const name = ref('')
  // ── M4 嵌套智能夹：父级选择（null = 根级）。候选集排除自身与自身后代（防环，
  //    与主进程 assertValidParent 同口径双保险）；实时计数按「子级 AND 待定父级祖先链」
  const parentAlbumId = ref<string | null>(null)
  const allSmartAlbums = ref<SmartAlbum[]>([])
  const parentCandidates = computed<Array<{ id: string; name: string; depth: number }>>(() => {
    const byId = new Map(allSmartAlbums.value.map((a) => [a.id, a]))
    const selfId = props.album?.id ?? null
    const depthOf = (start: string | null): number => {
      let d = 0
      let pid: string | null | undefined = start
      const seen = new Set<string>()
      while (pid && !seen.has(pid)) {
        seen.add(pid)
        d += 1
        pid = byId.get(pid)?.parentId ?? null
      }
      return d
    }
    const isSelfDescendant = (candidateId: string): boolean => {
      if (!selfId) return false
      let pid: string | null | undefined = candidateId
      const seen = new Set<string>()
      while (pid && !seen.has(pid)) {
        if (pid === selfId) return true // 候选是自己的后代（或自己）→ 不能当父级
        seen.add(pid)
        pid = byId.get(pid)?.parentId ?? null
      }
      return false
    }
    return allSmartAlbums.value
      .filter((a) => a.id !== selfId && !isSelfDescendant(a.id))
      .map((a) => ({ id: a.id, name: a.name, depth: depthOf(a.parentId) }))
  })
  const selectedTagIds = ref<string[]>([])
  const selectedKinds = ref<string[]>([])
  const favorite = ref(false)
  const minRating = ref(0)
  const formats = ref<string[]>([])
  const minWidth = ref<number | null>(null)
  const minHeight = ref<number | null>(null)
  const keyword = ref('')
  // —— §2.B 智能夹规则补齐 ——
  const colorHue = ref<HueBucket | null>(null)
  const minFileSizeKb = ref<number | null>(null)
  const maxFileSizeKb = ref<number | null>(null)
  const minDurationSec = ref<number | null>(null)
  const maxDurationSec = ref<number | null>(null)
  const sourceUrl = ref('')
  const descriptionKeyword = ref('')
  const matchCount = ref<number | null>(null)
  // —— D-012 对齐 Eagle：匹配模式 / 文件夹 / 修改日期 ——
  const matchMode = ref<'all' | 'any'>('all')
  const folderIds = ref<string[]>([])
  const modFrom = ref('')
  const modTo = ref('')
  // 「完全相等」语义（审查 P2-13）：FilterBar 保存的规则可能带 exact 字段（值为精确串），
  // 编辑回填 + 保存透传，否则一旦编辑保存该条件被静默丢弃
  const sourceUrlExact = ref('')
  const descriptionExact = ref('')
  const folders = ref<Array<{ id: string; name: string }>>([])

  // ── 二十九轮 G2：补齐「引擎早就支持、编辑器没入口」的条件 ──
  // 这些 key 正向映射 buildFiltersSpec() 都会产出（保存筛选下发过来时），
  // 之前编辑器打开再保存就静默丢掉——缺陷4 是同一族，只是当时只撞上 folderIds 一个。
  const tagLogic = ref<'any' | 'all' | 'exact'>('all')
  const tagNames = ref<string[]>([])
  const tagExcludeNames = ref<string[]>([])
  const untaggedOnly = ref(false)
  /** B-20：只筛缩略图生成失败（thumb_status=2）；原因在素材卡悬停提示里 */
  const thumbFailedOnly = ref(false)
  /** M4 标注维：''=不限（select 需要标量值，spec 的缺省不下发单独一层） */
  const annotationFilterSel = ref<'' | 'any' | 'none'>('')
  const shapesInclude = ref<string[]>([])
  const shapesExclude = ref<string[]>([])
  const ratingsInclude = ref<number[]>([])
  const ratingsExclude = ref<number[]>([])
  const folderExcludeIds = ref<string[]>([])
  const ratioW = ref<number | null>(null)
  const ratioH = ref<number | null>(null)
  const resolutionMin = ref<number | null>(null)
  const maxWidth = ref<number | null>(null)
  const maxHeight = ref<number | null>(null)
  const impFrom = ref('')
  const impTo = ref('')
  const takenFrom = ref('')
  const takenTo = ref('')
  const excludeKeyword = ref('')
  const semanticQuery = ref('')
  // —— D-023 算子补齐：文件名开头/结尾/正则、注释有无内容、添加日期相对窗 ——
  const nameBeginsWith = ref('')
  const nameEndsWith = ref('')
  const nameRegex = ref('')
  /** 注释内容三态：''=不限 / 'empty'=没有内容 / 'has'=有内容（映射 descriptionEmpty / descriptionHasContent） */
  const descriptionContentSel = ref<'' | 'empty' | 'has'>('')
  const importedWithinDays = ref<number | null>(null)
  const semantic = useSemanticSearch()
  /** 模型在不在位决定这条条件是「生效」还是「判定无匹配」，界面要说清 */
  const semanticReady = computed(() => semantic.state.value.ready)
  const closeHex = ref('')
  const closeAccuracy = ref(20)
  const extExclude = ref<string[]>([])
  /** 来源 URL / 注释的「完全相等」是独立字段，回填自 exact 而包含档为空时也要保住 */

  /**
   * 表单没有对应控件的规则键原样带走。
   * 这是"编辑不丢条件"的兜底：以后主进程加谓词而编辑器还没跟上时，
   * 用户编辑保存也不会把那条抹掉；带走的键会在界面上列出来（unownedLabels）。
   */
  const passthrough = ref<SmartAlbumRules>({})

  const unownedLabels = computed<string[]>(() =>
    Object.keys(passthrough.value).map((k) => RULE_LABEL[k] ?? k)
  )

  /** 左键=包含，右键=排除（Eagle 形状弹层语义）；同一项不会同时出现在两侧 */
  function toggleShape(key: string, include: boolean): void {
    const list = include ? shapesInclude.value : shapesExclude.value
    const other = include ? shapesExclude.value : shapesInclude.value
    const i = list.indexOf(key)
    if (i >= 0) {
      list.splice(i, 1)
      return
    }
    list.push(key)
    const j = other.indexOf(key)
    if (j >= 0) other.splice(j, 1)
  }

  /** 交互同形状那组：同一项不会同时出现在两侧 */
  function toggleRating(r: number, include: boolean): void {
    const list = include ? ratingsInclude.value : ratingsExclude.value
    const other = include ? ratingsExclude.value : ratingsInclude.value
    const i = list.indexOf(r)
    if (i >= 0) {
      list.splice(i, 1)
      return
    }
    list.push(r)
    const j = other.indexOf(r)
    if (j >= 0) other.splice(j, 1)
  }

  const splitList = (s: string): string[] =>
    s
      .split(/[,，、]/)
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean)

  const tagNamesText = computed({
    get: () => tagNames.value.join(', '),
    set: (v: string) => {
      tagNames.value = v
        .split(/[,，、]/)
        .map((x) => x.trim())
        .filter(Boolean)
    }
  })
  const extExcludeText = computed({
    get: () => extExclude.value.join(', '),
    set: (v: string) => {
      extExclude.value = splitList(v)
    }
  })
  // 0 = 不限；resolutionMin 用 null 表达，select 需要标量值所以单独一层
  const resolutionMinSel = computed({
    get: () => resolutionMin.value ?? 0,
    set: (v: number) => {
      resolutionMin.value = v > 0 ? v : null
    }
  })

  onMounted(async () => {
    // 就绪态要现问一次：不刷的话，用户刚在设置页下完模型、开这个弹窗还看到「未下载」
    void semantic.refreshReady()
    const a = props.album
    const src: SmartAlbumRules | null = a ? a.rules : (props.presetRules ?? null)
    if (src) {
      name.value = a?.name ?? ''
      // M4：编辑既有夹时回填其父级（null = 根级）
      parentAlbumId.value = a?.parentId ?? null
      selectedTagIds.value = src.tags ?? []
      selectedKinds.value = src.kinds ?? []
      favorite.value = src.favorite ?? false
      minRating.value = src.minRating ?? 0
      // 扩展名条件有两种来源：手工建的智能夹存 formats（带点），
      // 「保存筛选」下发的是 fileExtsInclude（不带点）——两边都要吃得下
      formats.value = [...(src.formats ?? []), ...(src.fileExtsInclude ?? [])]
        .map((f) => f.replace(/^\./, '').toLowerCase())
        .filter((f, i, arr) => f && arr.indexOf(f) === i)
      minWidth.value = src.minWidth ?? null
      minHeight.value = src.minHeight ?? null
      keyword.value = src.keyword ?? ''
      colorHue.value = (src.colorHue as HueBucket) ?? null
      minFileSizeKb.value = src.minFileSize ? Math.round(src.minFileSize / 1024) : null
      maxFileSizeKb.value = src.maxFileSize ? Math.round(src.maxFileSize / 1024) : null
      minDurationSec.value = src.minDurationMs ? Math.round(src.minDurationMs / 1000) : null
      maxDurationSec.value = src.maxDurationMs ? Math.round(src.maxDurationMs / 1000) : null
      sourceUrl.value = src.sourceUrl ?? ''
      sourceUrlExact.value = src.sourceUrlExact ?? ''
      descriptionKeyword.value = src.descriptionKeyword ?? ''
      descriptionExact.value = src.descriptionExact ?? ''
      matchMode.value = src.match ?? 'all'
      folderIds.value = [...(src.folderIds ?? [])]
      modFrom.value = toDateInputValue(src.modifiedFrom)
      modTo.value = toDateInputValue(src.modifiedTo)
      // —— G2 补齐项回填 ——
      tagNames.value = [
        ...(src.tagNamesAny ?? []),
        ...(src.tagNamesAll ?? []),
        ...(src.tagNamesExact ?? [])
      ]
      tagLogic.value = src.tagNamesExact?.length ? 'exact' : src.tagNamesAny?.length ? 'any' : 'all'
      tagExcludeNames.value = [...(src.tagNamesExclude ?? [])]
      untaggedOnly.value = !!src.untaggedOnly
      thumbFailedOnly.value = src.thumbFailed === true
      annotationFilterSel.value = src.annotationFilter ?? ''
      shapesInclude.value = [...(src.shapesInclude ?? [])]
      shapesExclude.value = [...(src.shapesExclude ?? [])]
      ratingsInclude.value = [...(src.ratingsInclude ?? [])]
      ratingsExclude.value = [...(src.ratingsExclude ?? [])]
      folderExcludeIds.value = [...(src.folderExcludeIds ?? [])]
      ratioW.value = src.ratioWidth ?? null
      ratioH.value = src.ratioHeight ?? null
      resolutionMin.value = src.resolutionMin ?? null
      maxWidth.value = src.maxWidth ?? null
      maxHeight.value = src.maxHeight ?? null
      impFrom.value = toDateInputValue(src.importedFrom)
      impTo.value = toDateInputValue(src.importedTo)
      takenFrom.value = toDateInputValue(src.takenFrom)
      takenTo.value = toDateInputValue(src.takenTo)
      excludeKeyword.value = src.excludeKeyword ?? ''
      semanticQuery.value = src.semanticQuery ?? ''
      // D-023 算子补齐回填
      nameBeginsWith.value = src.nameBeginsWith ?? ''
      nameEndsWith.value = src.nameEndsWith ?? ''
      nameRegex.value = src.nameRegex ?? ''
      descriptionContentSel.value =
        src.descriptionEmpty === true ? 'empty' : src.descriptionHasContent === true ? 'has' : ''
      importedWithinDays.value = src.importedWithinDays ?? null
      closeHex.value = src.colorClose?.hex ?? ''
      closeAccuracy.value = src.colorClose?.accuracy ?? 20
      extExclude.value = [...(src.fileExtsExclude ?? [])]
      // D-022 条件组回填：描述表管得了的键进行，其余原样进组内 extra 兜底
      groups.value = (src.groups ?? []).map((g) => {
        const { rows, extra } = rowsFromGroupRules((g.rules ?? {}) as Record<string, unknown>)
        return { match: g.match === 'any' ? 'any' : 'all', not: g.not === true, rows, extra }
      })
      // 表单没有控件的键原样带走，并在界面上列出来——编辑保存不得把它们抹掉
      passthrough.value = Object.fromEntries(
        Object.entries(src).filter(([k]) => !OWNED_RULE_KEYS.includes(k as never))
      ) as SmartAlbumRules
    }
    // D-012 文件夹条件选项
    try {
      const all = await window.api.photos.listPhotoFolders()
      folders.value = all.map((f) => ({ id: f.id, name: f.name }))
    } catch {
      /* ignore */
    }
    // M4 父级候选（排除自身/自身后代见 parentCandidates）
    try {
      allSmartAlbums.value = await window.api.photos.listSmartAlbums()
    } catch {
      /* ignore */
    }
  })

  const currentRules = computed<SmartAlbumRules>(() => {
    const rules: SmartAlbumRules = {}
    if (selectedTagIds.value.length > 0) rules.tags = [...selectedTagIds.value]
    if (selectedKinds.value.length > 0) rules.kinds = [...selectedKinds.value]
    if (favorite.value) rules.favorite = true
    if (minRating.value > 0) rules.minRating = minRating.value
    if (typeof minWidth.value === 'number' && minWidth.value > 0) rules.minWidth = minWidth.value
    if (typeof minHeight.value === 'number' && minHeight.value > 0)
      rules.minHeight = minHeight.value
    if (keyword.value.trim()) rules.keyword = keyword.value.trim()
    if (colorHue.value) rules.colorHue = colorHue.value
    if (typeof minFileSizeKb.value === 'number' && minFileSizeKb.value > 0)
      rules.minFileSize = minFileSizeKb.value * 1024
    if (typeof maxFileSizeKb.value === 'number' && maxFileSizeKb.value > 0)
      rules.maxFileSize = maxFileSizeKb.value * 1024
    if (typeof minDurationSec.value === 'number' && minDurationSec.value > 0)
      rules.minDurationMs = minDurationSec.value * 1000
    if (typeof maxDurationSec.value === 'number' && maxDurationSec.value > 0)
      rules.maxDurationMs = maxDurationSec.value * 1000
    if (sourceUrl.value.trim()) {
      rules.sourceUrl = sourceUrl.value.trim()
      if (sourceUrlExact.value.trim()) rules.sourceUrlExact = sourceUrlExact.value.trim()
    }
    if (descriptionKeyword.value.trim()) {
      rules.descriptionKeyword = descriptionKeyword.value.trim()
      if (descriptionExact.value.trim()) rules.descriptionExact = descriptionExact.value.trim()
    }
    if (matchMode.value === 'any') rules.match = 'any'
    if (folderIds.value.length > 0) rules.folderIds = [...folderIds.value]
    const modFromMs = localDayMs(modFrom.value)
    if (modFromMs !== null) rules.modifiedFrom = modFromMs
    const modToMs = localDayMs(modTo.value, true)
    if (modToMs !== null) rules.modifiedTo = modToMs
    // —— G2 补齐项写回 ——
    const names = tagNames.value.map((n) => n.trim()).filter(Boolean)
    if (names.length > 0) {
      if (tagLogic.value === 'any') rules.tagNamesAny = names
      else if (tagLogic.value === 'exact') rules.tagNamesExact = names
      else rules.tagNamesAll = names
    }
    if (tagExcludeNames.value.length > 0) rules.tagNamesExclude = [...tagExcludeNames.value]
    if (untaggedOnly.value) rules.untaggedOnly = true
    if (thumbFailedOnly.value) rules.thumbFailed = true
    if (annotationFilterSel.value) rules.annotationFilter = annotationFilterSel.value
    if (shapesInclude.value.length > 0) rules.shapesInclude = [...shapesInclude.value]
    if (shapesExclude.value.length > 0) rules.shapesExclude = [...shapesExclude.value]
    // 两键原样并存写回：引擎（buildSmartAlbumWhere / matchRating）语义是包含集优先，
    // 旧规则若两键都有，编辑保存不得把排除集抹掉——只写其一才是丢条件
    if (ratingsInclude.value.length > 0) rules.ratingsInclude = [...ratingsInclude.value]
    if (ratingsExclude.value.length > 0) rules.ratingsExclude = [...ratingsExclude.value]
    if (folderExcludeIds.value.length > 0) rules.folderExcludeIds = [...folderExcludeIds.value]
    if (ratioW.value && ratioH.value) {
      rules.ratioWidth = ratioW.value
      rules.ratioHeight = ratioH.value
    }
    if (resolutionMin.value) rules.resolutionMin = resolutionMin.value
    if (maxWidth.value) rules.maxWidth = maxWidth.value
    if (maxHeight.value) rules.maxHeight = maxHeight.value
    const impFromMs = localDayMs(impFrom.value)
    if (impFromMs !== null) rules.importedFrom = impFromMs
    const impToMs = localDayMs(impTo.value, true)
    if (impToMs !== null) rules.importedTo = impToMs
    const takenFromMs = localDayMs(takenFrom.value)
    if (takenFromMs !== null) rules.takenFrom = takenFromMs
    const takenToMs = localDayMs(takenTo.value, true)
    if (takenToMs !== null) rules.takenTo = takenToMs
    if (excludeKeyword.value.trim()) rules.excludeKeyword = excludeKeyword.value.trim()
    if (semanticQuery.value.trim()) rules.semanticQuery = semanticQuery.value.trim()
    // D-023 算子补齐写回（正则只在通过校验时下发——非法时禁保存兜底，这里不放行脏值）
    if (nameBeginsWith.value.trim()) rules.nameBeginsWith = nameBeginsWith.value.trim()
    if (nameEndsWith.value.trim()) rules.nameEndsWith = nameEndsWith.value.trim()
    if (nameRegex.value.trim() && !topLevelRegexError.value)
      rules.nameRegex = nameRegex.value.trim()
    if (descriptionContentSel.value === 'empty') rules.descriptionEmpty = true
    else if (descriptionContentSel.value === 'has') rules.descriptionHasContent = true
    if (typeof importedWithinDays.value === 'number' && importedWithinDays.value > 0)
      rules.importedWithinDays = Math.round(importedWithinDays.value)
    if (/^#?[0-9a-fA-F]{6}$/.test(closeHex.value.trim())) {
      const hex = closeHex.value.trim()
      rules.colorClose = {
        hex: hex.startsWith('#') ? hex : `#${hex}`,
        accuracy: closeAccuracy.value
      }
    }
    if (extExclude.value.length > 0) rules.fileExtsExclude = [...extExclude.value]
    // 正向映射统一用 fileExtsInclude；formats 只作为旧数据的读入形态，不再写回，
    // 否则同一条扩展名条件会以两种形状各存一份、被 AND 成两个谓词
    if (formats.value.length > 0) {
      rules.fileExtsInclude = formats.value.map((f) => f.replace(/^\./, '').toLowerCase())
    }
    // D-022 条件组写回：只产出「真实存在且组内有条件」的 groups——
    // 旧规则（无组）保存后形状不变（读侧/命中集都不动），空组不留死键
    const serializedGroups = groups.value
      .map(serializeGroup)
      .filter((g) => Object.keys((g.rules ?? {}) as object).length > 0)
    if (serializedGroups.length > 0) rules.groups = serializedGroups
    return { ...passthrough.value, ...rules }
  })

  // 条件变化时实时试跑匹配数量（防抖 300ms + 序号守卫：
  // 慢的旧请求回来时不得覆盖新一轮计数；卸载后定时器不再触发全库查询；
  // 引擎拒编译（超限/结构损坏）时把错误念在计数行上，而不是永远「正在计算」）
  // M4：父级选择也进依赖——计数按「当前规则 AND 待定父级的祖先链」口径，
  // 与保存后打开该夹看到的一致（编辑既有夹时 excludeId 把自己摘出链条）
  const countError = ref('')
  let debounceTimer: number | undefined
  let rulesQuerySeq = 0
  watch(
    [currentRules, parentAlbumId],
    () => {
      window.clearTimeout(debounceTimer)
      const seq = ++rulesQuerySeq
      debounceTimer = window.setTimeout(async () => {
        if (seq !== rulesQuerySeq) return
        try {
          const result = await window.api.photos.queryPhotosByRules(currentRules.value, {
            parentId: parentAlbumId.value,
            excludeId: props.album?.id
          })
          if (seq !== rulesQuerySeq) return
          matchCount.value = result.length
          countError.value = ''
        } catch (error) {
          if (seq === rulesQuerySeq) {
            matchCount.value = null
            countError.value = (error as Error)?.message ?? '未知错误'
          }
        }
      }, 300)
    },
    { immediate: true }
  )
  onUnmounted(() => window.clearTimeout(debounceTimer))

  function toggleTag(id: string): void {
    const i = selectedTagIds.value.indexOf(id)
    if (i >= 0) selectedTagIds.value.splice(i, 1)
    else selectedTagIds.value.push(id)
  }

  function toggleKind(k: AssetKind): void {
    const i = selectedKinds.value.indexOf(k)
    if (i >= 0) selectedKinds.value.splice(i, 1)
    else selectedKinds.value.push(k)
  }

  function toggleFormat(f: string): void {
    const i = formats.value.indexOf(f)
    if (i >= 0) formats.value.splice(i, 1)
    else formats.value.push(f)
  }

  async function handleSave(): Promise<void> {
    const trimmed = name.value.trim()
    if (!trimmed) return
    // D-023：非法正则禁保存（行内已报错，这里再挡一道防回车直提）
    if (hasRegexError.value) {
      toast.error('无法保存', { description: '存在非法正则表达式，请先修正标红的条件' })
      return
    }
    // D-022：保存前按 v2 结构校验（口径与主进程引擎一致：深度/组节点上限、组形状）。
    // 不能把一条查询期必炸的规则存进库——编辑器是嵌套规则的唯一合法写入方，
    // 这里挡住之后主进程保存链无需加第二道校验
    const check = validateSmartAlbumRules(currentRules.value)
    if (!check.ok) {
      toast.error('无法保存', { description: check.error })
      return
    }
    try {
      if (props.album) {
        await window.api.photos.updateSmartAlbum(props.album.id, {
          name: trimmed,
          rules: currentRules.value,
          // M4：父级随保存下发（null = 移回根级；环由主进程 assertValidParent 拒绝）
          parentId: parentAlbumId.value
        })
        toast.success('智能文件夹已更新')
      } else {
        await window.api.photos.createSmartAlbum(trimmed, currentRules.value, parentAlbumId.value)
        toast.success('智能文件夹已创建')
      }
      emit('saved')
      emit('close')
    } catch (error) {
      toast.error('保存失败', { description: (error as Error).message })
    }
  }

  return {
    ALL_FORMATS,
    ALL_KINDS,
    GROUP_RULE_DEFS,
    KIND_LABELS,
    MAX_GROUPS,
    MAX_GROUP_ROWS,
    RATING_OPTIONS,
    SHAPE_OPTIONS,
    TAG_LOGICS,
    addGroup,
    addRow,
    allSmartAlbums,
    annotationFilterSel,
    checkRegexPattern,
    closeAccuracy,
    closeHex,
    colorHue,
    countError,
    currentRules,
    debounceTimer,
    descriptionContentSel,
    descriptionExact,
    descriptionKeyword,
    excludeKeyword,
    extExclude,
    extExcludeText,
    favorite,
    folderExcludeIds,
    folderIds,
    folders,
    formats,
    groups,
    handleSave,
    hasRegexError,
    impFrom,
    impTo,
    importedWithinDays,
    keyword,
    matchCount,
    matchMode,
    maxDurationSec,
    maxFileSizeKb,
    maxHeight,
    maxWidth,
    minDurationSec,
    minFileSizeKb,
    minHeight,
    minRating,
    minWidth,
    modFrom,
    modTo,
    name,
    nameBeginsWith,
    nameEndsWith,
    nameRegex,
    onRowKeyChange,
    parentAlbumId,
    parentCandidates,
    passthrough,
    ratingOptionLabel,
    ratingsExclude,
    ratingsInclude,
    ratioH,
    ratioW,
    removeGroup,
    resolutionMin,
    resolutionMinSel,
    rowRegexError,
    rulesQuerySeq,
    selectedKinds,
    selectedTagIds,
    semantic,
    semanticQuery,
    semanticReady,
    shapesExclude,
    shapesInclude,
    sourceUrl,
    sourceUrlExact,
    splitList,
    tagExcludeNames,
    tagLogic,
    tagNames,
    tagNamesText,
    takenFrom,
    takenTo,
    thumbFailedOnly,
    toast,
    toggleFormat,
    toggleKind,
    toggleRating,
    toggleShape,
    toggleTag,
    topLevelRegexError,
    unownedLabels,
    untaggedOnly,
    useSemanticSearch,
    validateSmartAlbumRules
  }
}
