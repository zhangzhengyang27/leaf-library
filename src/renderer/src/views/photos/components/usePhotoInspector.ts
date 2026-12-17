/**
 * PhotoInspector 逻辑层（从组件拆出）：单图元数据/编辑（标签/备注/评分/收藏/名称/标注/链接）、
 * 批量编辑、EXIF/OCR/文档/分析状态、区块拖拽排序、导出与壁纸/旋转入口。
 */
/**
 * PhotoInspector · 常驻属性/信息面板（§3 L2）
 *
 * - 选中 1 张：展示元数据（尺寸/大小/时长/路径/创建时间/EXIF/主色），并就地编辑
 *   标签（增删）、备注（失焦即存）、星级评分、收藏。
 * - 选中多张：切换为「批量编辑」态，统一应用标签 / 评分 / 备注（调用既有批量 action）。
 * 默认随选中态展开，关闭即清空选择。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import PluginSandbox from '@components/plugins/PluginSandbox.vue'
import { usePluginRegistry } from '@renderer/composables/usePluginRegistry'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Photo } from '../../../types/photo'
import { KIND_LABELS, isEditableImageFile } from '@shared/assetTypes'
import { isBitmapImageAsset } from '@shared/assetVisuals'
import { ANALYSIS_STAGE_LABELS, ANALYSIS_STAGES, type AnalysisStage } from '@shared/analysis'
import { buildItemLink } from '@shared/deepLink'
import { usePhotoData } from '../composables/usePhotoData'
import { usePhotoActions } from '../composables/usePhotoActions'
import { useWallpaper } from '../composables/useWallpaper'
import { useContextMenu, type MenuItem } from '@composables/useContextMenu'
import { useToast } from '@composables/useToast'
import { useTheme } from '@composables/useTheme'
import { mediaUrl } from '@renderer/utils/mediaPath'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { useLibraryCommandPalette } from '@composables/useLibraryCommandPalette'
import {
  COLLAPSE_KEY,
  SECTION_ORDER_KEY,
  loadInspectorCollapsed,
  loadSectionOrder,
  INSPECTOR_SECTIONS,
  moveSection,
  normalizeSectionOrder,
  type InspectorSectionId
} from './inspectorSectionOrder'
import {
  fmtSize,
  fmtDate,
  fmtDuration,
  pureNameOf,
  extWithDotOf,
  extLabel,
  buildExifRows,
  buildAdvancedRows,
  hasGpsOf
} from './photoInspectorHelpers'
import { useInspectorMiniMap } from './useInspectorMiniMap'
import { useInspectorAnnotations } from './useInspectorAnnotations'

/**
 * 代码审查 P0-11：props 从 photoIds（内部再 find）改为直接接收 Photo[]，
 * 由父层用 Map 索引 O(1) 解析，避免每次 allPhotos 变化都 O(N×M) 重算。
 */

export interface PhotoInspectorProps {
  photos: Photo[]
  expanded?: boolean
}

export interface PhotoInspectorEmit {
  (e: 'close'): void
  (e: 'open-folder', folderId: string): void
  (e: 'add-to-folder'): void
  (e: 'relinked'): void
  (e: 'analysis-changed'): void
}

export function usePhotoInspector(
  props: PhotoInspectorProps & { expanded: boolean },
  emit: PhotoInspectorEmit
) {
  const data = usePhotoData()
  const toast = useToast()
  const actions = usePhotoActions()
  const wallpaper = useWallpaper()
  const palette = useLibraryCommandPalette()

  const photos = computed<Photo[]>(() => props.photos)
  const single = computed<Photo | null>(() => (photos.value.length === 1 ? photos.value[0] : null))

  /** E-10：只展示已经跑过、或明确失败/忽略的阶段，避免空面板噪声 */
  const ANALYSIS_STATE_LABELS = {
    pending: '等待',
    running: '处理中',
    done: '完成',
    failed: '失败',
    ignored: '已忽略'
  } as const

  const analysisRows = computed(() => {
    const status = single.value?.analysis
    if (!status) return []
    return ANALYSIS_STAGES.filter((stage) => status[stage]).map((stage) => ({
      stage,
      label: ANALYSIS_STAGE_LABELS[stage],
      ...status[stage]!
    }))
  })

  const analysisBusy = ref<Record<string, boolean>>({})
  /** D-12：OCR 低置信提示阈值（设置页可改；默认 60） */
  const ocrThreshold = ref(60)

  function analysisStateClass(state: string): string {
    if (state === 'failed') return 'text-danger'
    if (state === 'ignored') return 'text-fg-muted'
    if (state === 'running') return 'text-fg-brand'
    if (state === 'done') return 'text-fg-secondary'
    return 'text-fg-tertiary'
  }

  async function retryAnalysis(stage: AnalysisStage): Promise<void> {
    const id = single.value?.id
    if (!id || analysisBusy.value[stage]) return
    analysisBusy.value = { ...analysisBusy.value, [stage]: true }
    try {
      const r = await window.api.photos.retryAnalysis(id, stage)
      if (r.ok) toast.success(`已重新排队：${ANALYSIS_STAGE_LABELS[stage]}`)
      else toast.error('重试失败', { description: r.error ?? '未知错误' })
      emit('analysis-changed')
    } catch (error) {
      toast.error('重试失败', { description: (error as Error).message })
    } finally {
      analysisBusy.value = { ...analysisBusy.value, [stage]: false }
    }
  }

  async function ignoreAnalysis(stage: AnalysisStage): Promise<void> {
    const id = single.value?.id
    if (!id || analysisBusy.value[stage]) return
    analysisBusy.value = { ...analysisBusy.value, [stage]: true }
    try {
      const r = await window.api.photos.ignoreAnalysis(id, stage)
      if (r.ok) toast.success(`已忽略：${ANALYSIS_STAGE_LABELS[stage]}`)
      else toast.error('忽略失败', { description: r.error ?? '未知错误' })
      emit('analysis-changed')
    } catch (error) {
      toast.error('忽略失败', { description: (error as Error).message })
    } finally {
      analysisBusy.value = { ...analysisBusy.value, [stage]: false }
    }
  }

  /** R3：所属文件夹链（根→叶；Leaf 模型为单文件夹归属） */
  const folderChain = computed(() => {
    const fid = single.value?.folderId
    if (!fid) return []
    const byId = new Map(data.folders.value.map((f) => [f.id, f]))
    const chain: Array<{ id: string; name: string }> = []
    let cur = byId.get(fid)
    let guard = 0
    while (cur && guard < 32) {
      chain.unshift({ id: cur.id, name: cur.name })
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
      guard += 1
    }
    return chain
  })
  const isBatch = computed(() => photos.value.length > 1)

  // —— 阶段 5.1 检查器插件扩展点（category=inspector 的插件渲染到面板底部） ——
  // P1（D-025）：改读 usePluginRegistry 的 enabled 视图——禁用插件即时消失
  const { enabledPlugins: registryEnabled, reload: reloadRegistry } = usePluginRegistry()
  const inspectorPlugins = computed(() =>
    registryEnabled.value.filter((p) => p.category === 'inspector')
  )
  onMounted(() => {
    void reloadRegistry()
    // D-12：低置信提示阈值与设置页一致；取不到就按默认 60
    if (typeof window.api.photos.ocrStatus === 'function') {
      void window.api.photos
        .ocrStatus()
        .then((s) => {
          ocrThreshold.value = s.minConfidence
        })
        .catch(() => undefined)
    }
  })

  /** 注入给插件的当前素材摘要（白名单字段，避免暴露 filePath 等敏感路径） */
  const pluginPayload = computed(() => {
    const p = single.value
    if (!p) return null
    return {
      id: p.id,
      fileName: p.fileName,
      kind: p.kind,
      width: p.width ?? null,
      height: p.height ?? null,
      fileSize: p.fileSize,
      rating: p.rating,
      isFavorite: p.isFavorite,
      tags: p.tags,
      description: p.description ?? null,
      durationMs: p.durationMs ?? null,
      thumbUrl: `thumb://256/${p.id}`,
      bigThumbUrl: `thumb://1024/${p.id}`,
      // F20 插件扩展字段（白名单元数据，不含任何磁盘路径）
      ext: (p.fileName.split('.').pop() ?? '').toLowerCase(),
      cameraModel: p.cameraModel ?? null,
      lensModel: p.lensModel ?? null,
      iso: p.iso ?? null,
      aperture: p.aperture ?? null,
      shutter: p.shutter ?? null,
      focalLength: p.focalLength ?? null,
      latitude: p.latitude ?? null,
      longitude: p.longitude ?? null,
      takenAt: p.takenAt ?? null,
      importedAt: p.importedAt,
      sourceUrl: p.sourceUrl ?? null
    }
  })

  // 单图：备注草稿（失焦即存）
  const descDraft = ref('')
  watch(
    () => single.value?.id,
    () => {
      descDraft.value = single.value?.description ?? ''
    },
    { immediate: true }
  )

  const newSingleTag = ref('')
  const newBatchTag = ref('')
  const batchDesc = ref('')
  const batchRating = ref(0)

  // —— 二十一轮：Eagle「＋ 添加标签」按钮 ——点击就地展开输入框，提交/失焦收回
  const tagInputOpen = ref(false)
  const tagInputEl = ref<HTMLInputElement | null>(null)
  watch(tagInputOpen, (open) => {
    if (open) nextTick(() => tagInputEl.value?.focus())
  })

  /** 评分：点击当前星级=清除（Eagle 无独立「清除」钮） */
  function toggleRating(r: number): void {
    void setRating(single.value?.rating === r ? 0 : r)
  }

  async function saveDescription(): Promise<void> {
    if (!single.value) return
    await actions.handleSetDescription(single.value.id, descDraft.value.trim())
  }
  async function addSingleTag(): Promise<void> {
    if (!single.value || !newSingleTag.value.trim()) return
    await actions.handleAddTag(single.value.id, newSingleTag.value.trim())
    newSingleTag.value = ''
    tagInputOpen.value = false
  }
  async function removeSingleTag(tag: string): Promise<void> {
    if (!single.value) return
    await actions.handleRemoveTag(single.value.id, tag)
  }
  async function setRating(r: number): Promise<void> {
    if (!single.value) return
    await actions.handleSetRating(single.value.id, r)
  }

  // —— 三轮 G11：Eagle 式检查器结构（就地名称/置顶/导出）——

  /** 十五轮 B6：Eagle 名称框只显纯名，扩展名在预览徽标上；保存时自动拼回 */
  /** 名称就地编辑草稿（Eagle：名称 textarea 直接可编辑） */
  const nameDraft = ref('')
  watch(
    () => single.value?.id,
    () => {
      nameDraft.value = single.value ? pureNameOf(single.value.fileName) : ''
    },
    { immediate: true }
  )

  /** 单选重命名：字面量写入（pattern 不含 {n}）；用户没写扩展名时自动补原扩展名 */
  /**
   * 已提交过的目标名（审查 P3-44 的正确形态）。Enter 提交后 blur 会再触发一次，
   * 去重键是「本次要写入的名字」本身：切换素材（下方 watch 清空）或改成别的名字
   * 都会重新放行。早先用布尔标志做奇偶翻转，成功路径与同名早退路径都不复位，
   * 于是隔一次改名就被静默吞掉。
   */
  let committedName: string | null = null
  watch(
    () => single.value?.id,
    () => {
      committedName = null
    }
  )
  async function commitName(): Promise<void> {
    const p = single.value
    if (!p) return
    const trimmed = nameDraft.value.trim()
    const ext = extWithDotOf(p.fileName)
    const target =
      ext && trimmed.toLowerCase().endsWith(ext.toLowerCase()) ? trimmed : trimmed + ext
    if (!trimmed || target === p.fileName) return
    if (committedName === target) return
    committedName = target
    try {
      const result = await window.api.photos.renamePhotos([{ id: p.id, pattern: target, start: 1 }])
      if (result.renamed.length > 0) {
        toast.success('已重命名', { description: result.renamed[0].fileName })
        await data.loadPhotos()
      } else if (result.conflicts.length > 0) {
        toast.error('重命名失败', { description: '同目录下已存在同名文件' })
        nameDraft.value = pureNameOf(p.fileName)
        committedName = null // 允许用户换个名字或直接重试
      }
    } catch (error) {
      committedName = null
      toast.error('重命名失败', { description: (error as Error).message })
    }
  }

  /** 置顶（Eagle：检查器右上 pin） */
  async function togglePinned(): Promise<void> {
    const p = single.value
    if (!p) return
    try {
      const updated = await window.api.photos.setPinned(p.id, !p.pinnedAt)
      if (updated) data.replacePhotoLocal(updated)
    } catch (error) {
      toast.error('置顶失败', { description: (error as Error).message })
    }
  }

  const {
    annotations,
    annotationDraft,
    annotationError,
    annotationStamp,
    addAnnotation,
    removeAnnotation,
    exportAnnotations,
    focusedAnnotationId,
    setAnnotationFocus,
    clearAnnotationFocus,
    annotationListEl
  } = useInspectorAnnotations(single, toast)
  function setAnnotationListEl(el: HTMLElement | null): void {
    annotationListEl.value = el
  }

  // —— 六轮：来源链接（Eagle 检查器 http:// 字段）——

  const urlDraft = ref('')
  watch(
    () => single.value?.id,
    () => {
      urlDraft.value = single.value?.sourceUrl ?? ''
    },
    { immediate: true }
  )

  async function saveSourceUrl(): Promise<void> {
    const p = single.value
    if (!p) return
    const trimmed = urlDraft.value.trim()
    if ((p.sourceUrl ?? '') === trimmed) return
    // 清空必须传 null——undefined 会被 updatePhoto 的「未指定不更新」守卫跳过。
    // 注意走单张通道：批量 updatePhotos 只持久化评分/描述/收藏/查看时间，不含 source_url
    const updated = await window.api.photos.update(p.id, { sourceUrl: trimmed || null })
    if (updated) data.replacePhotoLocal(updated)
    toast.success('已保存链接')
  }

  /** 六轮：文件夹 chip × 直接移出（Eagle 检查器形态，无确认弹窗） */
  async function removeFromFolder(): Promise<void> {
    const p = single.value
    if (!p?.folderId) return
    await window.api.photos.assignPhotosToFolder(null, [p.id])
    await data.loadFolders()
    await data.loadPhotos()
    toast.success('已移出文件夹')
  }

  async function exportSingle(): Promise<void> {
    const p = single.value
    if (p) void actions.exportSelected([p.id])
  }

  /** 十五轮 B4：主色板色点（palette 优先，退化单主色；Eagle 预览下方色点行）
   *  严格按类型裁剪：只有图片/视频才可能生成主色板，文本/音频等不展示空区块。 */
  const paletteColors = computed<string[]>(() => {
    const p = single.value
    if (!p || (p.kind !== 'image' && p.kind !== 'video')) return []
    if (p.palette && p.palette.length > 0) return p.palette
    return p.colorDominant ? [p.colorDominant] : []
  })

  /** 十五轮 B9：右下 ? 帮助钮 → 命令面板（快捷键/命令速查入口） */
  function openHelp(): void {
    palette.open()
  }

  /** 类型徽标（Eagle：检查器左上角 PNG 徽标） */
  const kindBadge = computed(() => {
    const p = single.value
    if (!p) return ''
    const i = p.fileName.lastIndexOf('.')
    return i >= 0 ? p.fileName.slice(i + 1).toUpperCase() : KIND_LABELS[p.kind]
  })

  /** 基本信息 · 格式（扩展名） */
  // —— 批量编辑 ——
  async function applyBatchTag(): Promise<void> {
    if (!newBatchTag.value.trim()) return
    await actions.addTagToMany(
      props.photos.map((p) => p.id),
      newBatchTag.value.trim()
    )
    newBatchTag.value = ''
  }
  async function applyBatchRating(r: number): Promise<void> {
    await actions.handleBatchUpdate(
      props.photos.map((p) => p.id),
      { rating: r }
    )
    batchRating.value = r
  }
  async function applyBatchDescription(): Promise<void> {
    await actions.handleBatchUpdate(
      props.photos.map((p) => p.id),
      {
        description: batchDesc.value.trim()
      }
    )
  }

  // —— 阶段 4.2 · EXIF 区块 ——

  const hasGps = computed(() => hasGpsOf(single.value))

  const hasExif = computed(() => buildExifRows(single.value, props.expanded).length > 0)

  const exifRows = computed<Array<{ label: string; value: string }>>(() =>
    buildExifRows(single.value, props.expanded)
  )

  const advancedRows = computed<Array<{ label: string; value: string; reveal?: boolean }>>(() =>
    buildAdvancedRows(single.value, props.expanded)
  )

  // —— ⑤ 检查器区块折叠记忆（Eagle 4.0：区块可折叠并记住状态） ——
  // 必须先于下方迷你地图 watch 声明：该 watch 依赖 inspectorCollapsed.exif 且 immediate

  const inspectorCollapsed = ref<Record<string, boolean>>(loadInspectorCollapsed())

  // —— G-12：检查器区块拖拽排序 + 重置（折叠状态仍由上方独立记忆） ——
  const sectionOrder = ref<InspectorSectionId[]>(loadSectionOrder())
  const draggedSection = ref<InspectorSectionId | null>(null)
  const sectionOrderChanged = computed(
    () => sectionOrder.value.join(',') !== INSPECTOR_SECTIONS.join(',')
  )

  function sectionOrderStyle(id: InspectorSectionId): Record<string, number> {
    return { order: sectionOrder.value.indexOf(id) }
  }

  function onSectionDragStart(id: InspectorSectionId, e: DragEvent): void {
    draggedSection.value = id
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
    }
  }

  function onSectionDrop(target: InspectorSectionId): void {
    const from = draggedSection.value
    draggedSection.value = null
    if (!from || from === target) return
    sectionOrder.value = moveSection(sectionOrder.value, from, target)
    try {
      localStorage.setItem(SECTION_ORDER_KEY, JSON.stringify(sectionOrder.value))
    } catch {
      /* ignore */
    }
  }

  function resetInspectorOrder(): void {
    sectionOrder.value = [...INSPECTOR_SECTIONS]
    try {
      localStorage.removeItem(SECTION_ORDER_KEY)
    } catch {
      /* ignore */
    }
  }

  // —— 阶段 4.2 · 迷你地图（有 GPS 时展示，点击跳地图视图） ——

  const tabs = useLibraryTabs()
  const { theme } = useTheme()
  const { miniMapEl, cityLabel } = useInspectorMiniMap({
    single,
    hasGps,
    inspectorCollapsed,
    theme
  })

  function openInMapView(): void {
    tabs.setView('map', '地图')
  }

  // —— 阶段 4.2 · 操作区 ——

  const canSetWallpaper = computed(() => !!single.value && isBitmapImageAsset(single.value))

  function revealInFolder(): void {
    actions.revealInFolder(photos.value)
  }

  async function copyFiles(): Promise<void> {
    const paths = photos.value.map((p) => p.filePath)
    if (paths.length === 0) return
    try {
      const ok = await window.api.photos.copyToClipboard(paths)
      if (ok) toast.success(`已复制 ${paths.length} 个文件`, { description: '可在 Finder 粘贴' })
      else toast.error('复制失败', { description: '文件不存在或已被移动' })
    } catch (error) {
      toast.error('复制失败', { description: (error as Error).message })
    }
  }

  /** 在访达里打开出处所在目录。主进程按"有没有素材把这个路径登记为 source_path"过白名单，
   *  所以这里不需要（也不应该）自己判断路径合法性 */
  function revealSourcePath(sourcePath: string): void {
    if (!sourcePath) return
    void window.api.photos.showInFolder(sourcePath)
  }

  /** 复制文档正文（officeparser 抽取） */
  async function copyDocText(): Promise<void> {
    const text = single.value?.docText
    if (!text) return
    try {
      const ok = await window.api.photos.copyText(text)
      if (ok) toast.success('已复制文档正文')
      else toast.error('复制失败')
    } catch (error) {
      toast.error('复制失败', { description: (error as Error).message })
    }
  }

  /** F12：复制 OCR 识别文字 */
  async function copyOcrText(): Promise<void> {
    const text = single.value?.ocrText
    if (!text) return
    try {
      const ok = await window.api.photos.copyText(text)
      if (ok) toast.success('已复制图片文字')
      else toast.error('复制失败')
    } catch (error) {
      toast.error('复制失败', { description: (error as Error).message })
    }
  }

  /**
   * leaf:// 深链（Eagle 检查器旁的「复制 Eagle 链接」）。
   * 只负责显示与复制——形状与合法性都在 @shared/deepLink 那一份里。
   */
  const deepLink = computed(() => (single.value ? buildItemLink(single.value.id) : ''))

  async function copyDeepLink(): Promise<void> {
    if (!deepLink.value) return
    try {
      const ok = await window.api.photos.copyText(deepLink.value)
      if (ok) toast.success('已复制素材链接')
      else toast.error('复制失败')
    } catch (error) {
      toast.error('复制失败', { description: (error as Error).message })
    }
  }

  function toggleInspectorSection(key: string): void {
    inspectorCollapsed.value = {
      ...inspectorCollapsed.value,
      [key]: !inspectorCollapsed.value[key]
    }
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(inspectorCollapsed.value))
    } catch {
      /* ignore */
    }
  }

  /** F11 收尾：断链素材在检查器中重新定位（主进程弹对话框，与右键菜单同一 IPC） */
  async function relinkFromInspector(): Promise<void> {
    const p = single.value
    if (!p?.missingAt) return
    try {
      const res = await window.api.storage.relinkPhoto(p.id)
      if (res.ok) {
        toast.success('已重新定位', {
          description: (res.photo as { filePath?: string } | undefined)?.filePath
        })
        emit('relinked')
      } else if (res.error !== '已取消') {
        toast.error('重新定位失败', { description: res.error })
      }
    } catch (error) {
      toast.error('重新定位失败', { description: (error as Error).message })
    }
  }

  function renameBatch(): void {
    actions.batchRenameOpen.value = true
  }

  /** 图标按钮放不下二级按钮：点击即展开策略菜单，菜单顶部说明本张图的适配结果 */
  /**
   * 就地编辑（旋转/翻转）。一个按钮弹菜单而不是摊成四个键：
   * 编辑是低频动作，底部按钮排已经给了壁纸/导出。
   *
   * 主进程在改之前会先把文件收进库内副本（本库多数素材直接指向桌面上的原文件，
   * 就地改写等于动用户自己的东西），所以这里不提示"原文件会被修改"——
   * 但要说清"库里这份会被改"，撤销不了。
   */
  const EDIT_MENU: MenuItem[] = [
    { key: 'rot-l', label: '向左旋转 90°', icon: 'ic-toolbar-rotate' },
    { key: 'rot-r', label: '向右旋转 90°', icon: 'ic-toolbar-rotate' },
    { key: 'rot-180', label: '旋转 180°', icon: 'ic-toolbar-rotate' },
    { key: 'sep', divider: true },
    { key: 'flip-h', label: '水平翻转', icon: 'ic-toolbar-flip' },
    { key: 'flip-v', label: '垂直翻转', icon: 'ic-toolbar-flip' }
  ]
  const editMenu = useContextMenu()
  const editing = ref(false)
  /** 只有单张、且格式允许原样写回时才给这颗键（HEIC/RAW 点了只会失败） */
  const canEditImage = computed(() => {
    const p = single.value
    return !!p && isEditableImageFile(p.fileName)
  })

  function pickImageEdit(event: MouseEvent): void {
    const p = single.value
    if (!p || editing.value) return
    editMenu.open(event.clientX, event.clientY, EDIT_MENU, (key) => void applyImageEdit(p, key))
  }

  async function applyImageEdit(p: Photo, key: string): Promise<void> {
    editing.value = true
    try {
      const r =
        key === 'rot-l'
          ? await window.api.edit.rotate(p.id, 270)
          : key === 'rot-r'
            ? await window.api.edit.rotate(p.id, 90)
            : key === 'rot-180'
              ? await window.api.edit.rotate(p.id, 180)
              : key === 'flip-h'
                ? await window.api.edit.flip(p.id, 'horizontal')
                : key === 'flip-v'
                  ? await window.api.edit.flip(p.id, 'vertical')
                  : { ok: false as const, error: '未知操作' }
      if (!r.ok) {
        toast.error('就地编辑失败', { description: r.error })
        return
      }
      toast.success('已就地修改库内文件', { description: '缩略图与相似度/颜色/向量正在重算' })
      // 宽高/文件大小/主色都变了：让处理管线跑完后由 onProcessing 换入新对象，
      // 这里再主动取一次，避免管线忙时界面停在旧数值
      const updated = await window.api.photos.getById(p.id)
      if (updated) data.replacePhotoLocal(updated)
    } finally {
      editing.value = false
    }
  }

  function pickWallpaper(event: MouseEvent): void {
    const p = single.value
    if (!p) return
    void wallpaper.openMenu(p, event.clientX, event.clientY)
  }

  return {
    ANALYSIS_STATE_LABELS,
    COLLAPSE_KEY,
    EDIT_MENU,
    INSPECTOR_SECTIONS,
    KIND_LABELS,
    SECTION_ORDER_KEY,
    actions,
    addAnnotation,
    addSingleTag,
    advancedRows,
    analysisBusy,
    analysisRows,
    analysisStateClass,
    annotationDraft,
    annotationError,
    annotationListEl,
    annotationStamp,
    annotations,
    applyBatchDescription,
    applyBatchRating,
    applyBatchTag,
    applyImageEdit,
    batchDesc,
    batchRating,
    buildAdvancedRows,
    buildExifRows,
    canEditImage,
    canSetWallpaper,
    cityLabel,
    clearAnnotationFocus,
    commitName,
    committedName,
    copyDeepLink,
    copyDocText,
    copyFiles,
    copyOcrText,
    data,
    deepLink,
    descDraft,
    draggedSection,
    editMenu,
    editing,
    exifRows,
    exportAnnotations,
    exportSingle,
    extLabel,
    extWithDotOf,
    fmtDate,
    fmtDuration,
    fmtSize,
    focusedAnnotationId,
    folderChain,
    hasExif,
    hasGps,
    hasGpsOf,
    mediaUrl,
    ignoreAnalysis,
    inspectorCollapsed,
    inspectorPlugins,
    isBatch,
    kindBadge,
    loadInspectorCollapsed,
    loadSectionOrder,
    miniMapEl,
    nameDraft,
    newBatchTag,
    newSingleTag,
    ocrThreshold,
    onSectionDragStart,
    onSectionDrop,
    openHelp,
    openInMapView,
    palette,
    paletteColors,
    photos,
    pickImageEdit,
    pickWallpaper,
    pluginPayload,
    pureNameOf,
    relinkFromInspector,
    removeAnnotation,
    removeFromFolder,
    removeSingleTag,
    renameBatch,
    resetInspectorOrder,
    retryAnalysis,
    revealInFolder,
    revealSourcePath,
    saveDescription,
    saveSourceUrl,
    sectionOrder,
    sectionOrderChanged,
    sectionOrderStyle,
    setAnnotationFocus,
    setAnnotationListEl,
    setRating,
    single,
    tabs,
    tagInputEl,
    tagInputOpen,
    theme,
    toast,
    toggleInspectorSection,
    togglePinned,
    toggleRating,
    urlDraft,
    wallpaper
  }
}
