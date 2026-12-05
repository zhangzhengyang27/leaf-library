<script setup lang="ts">
import type { ScreenshotSettings } from '@shared/ipc-contract'
import type { VectorStatus } from '@shared/vectorTypes'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { SUPPORTED_LOCALES, currentLocale, setLocale, type LocaleCode } from '@renderer/i18n'
import AppIcon from '@components/AppIcon.vue'
import UBadge from '@components/ui/UBadge.vue'
import UButton from '@components/ui/UButton.vue'
import UProgress from '@components/ui/UProgress.vue'
import USwitch from '@components/ui/USwitch.vue'
import UModal from '@components/ui/UModal.vue'
import { useToast } from '@composables/useToast'
import { notify } from '@composables/useNotifications'
import { useTheme, type Theme } from '../composables/useTheme'
import { usePhotoActions } from './photos/composables/usePhotoActions'
import {
  IMPORT_POLICY_OPTIONS,
  loadImportPolicy,
  saveImportPolicy
} from './photos/composables/importPolicy'
import type { ImportDuplicatePolicy } from '@shared/importTypes'
import {
  TRASH_RETENTION_OPTIONS,
  loadTrashRetentionDays,
  saveTrashRetentionDays
} from './photos/composables/trashRetention'
import {
  clearSearchAnalytics,
  getSearchAnalyticsSummary,
  isSearchAnalyticsEnabled,
  setSearchAnalyticsEnabled
} from '@renderer/utils/searchAnalytics'
import { isEscTop, popEscScope, pushEscScope } from '@renderer/utils/escStack'
import { isSearchAliasEnabled, setSearchAliasEnabled } from '@renderer/utils/searchAliasPref'
import { loadDoubleClickAction, type DoubleClickAction } from './photos/constants/appPreferences'
import { funnelSummary, readFunnel } from '@renderer/utils/onboardingFunnel'
import type { UpdateStatus, UpdateEvent } from '../types/update'
import type { InstalledPlugin } from '@renderer/types/plugin'
import { PLUGIN_CATEGORY_LABELS } from '@renderer/types/plugin'
import type { SystemInfo } from '../types/system'
import type { TelemetryMode } from '../types/log'
import type { LogPreview, ClipAudit } from '@shared/types'

/**
 * 二十八轮：偏好设置一比一复刻 Eagle（窗口卡 840×650：左侧导航 + 右侧卡片 +
 * 底部「保存设置 / 应用」）。页签与 Eagle 同序；无对应能力的页签（截图 /
 * AI 模型套件 / Eagle MCP / 预览设置）不做假开关，直接缺席——与本会话
 * 「标注」范围的处理一致。Leaf 增值页签：插件 / 剪藏。
 */

const { theme, setTheme, initTheme } = useTheme()
initTheme()

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const locale = computed<LocaleCode>({
  get: () => currentLocale(),
  set: (v) => setLocale(v)
})
const actions = usePhotoActions()

/** 返回素材库主界面 */
const goBack = (): void => {
  router.push('/photos').catch(() => {
    /* ignore */
  })
}

// ── 左侧导航（Eagle 同序）──

const NAV: Array<{ id: string; label: string; icon?: string; glyph?: string }> = [
  { id: 'general', label: '常用', icon: 'ic_home' },
  { id: 'sidebar', label: '左栏', icon: 'ic_toggle-sidebar' },
  { id: 'control', label: '操控', icon: 'ic-settings' },
  { id: 'shortcuts', label: '快捷键', glyph: '⌘' },
  { id: 'screenshot', label: '截图', glyph: '✂' },
  { id: 'notification', label: '通知', icon: 'ic_notification' },
  { id: 'privacy', label: '密码保护', icon: 'ic-lock' },
  { id: 'autoimport', label: '自动导入', icon: 'ic_download' },
  { id: 'ai', label: 'AI 模型与任务', icon: 'ic-ai' },
  { id: 'plugins', label: '插件', icon: 'ic-toolbar-plugin' },
  { id: 'clip', label: '剪藏', icon: 'ic_chrome' },
  { id: 'developer', label: '开发者选项', icon: 'ic-developer' }
]

/** A-02：按任务域分组（收集 / 整理 / 检索 / 预览与操控 / 自动化 / 系统） */
const NAV_GROUPS: Array<{ id: string; label: string }> = [
  { id: 'start', label: '常用' },
  { id: 'collect', label: '收集' },
  { id: 'organize', label: '整理' },
  { id: 'retrieve', label: '检索与 AI' },
  { id: 'preview', label: '预览与操控' },
  { id: 'automation', label: '自动化' },
  { id: 'system', label: '系统' }
]

/** 搜索用的同义词：只搜“自动导入”找不到“监控文件夹/导入”这类用户词 */
const NAV_META: Record<string, { group: string; keywords: string[] }> = {
  general: {
    group: 'start',
    keywords: ['主题', '外观', '深色', '浅色', '备份', '自动备份', '回收站', '保留', '语言']
  },
  sidebar: { group: 'organize', keywords: ['左栏', '侧栏', '显示项', '智能文件夹', '文件夹组'] },
  control: { group: 'preview', keywords: ['操控', '双击', '单击', '滚轮', '缩放', '预览'] },
  shortcuts: { group: 'preview', keywords: ['快捷键', '键盘', 'hotkey'] },
  screenshot: { group: 'collect', keywords: ['截图', '截屏', '屏幕'] },
  notification: { group: 'system', keywords: ['通知', '提醒', '声音'] },
  privacy: { group: 'system', keywords: ['密码', '锁', '隐私', '加密'] },
  autoimport: { group: 'collect', keywords: ['导入', '监控文件夹', '自动导入', 'watch'] },
  ai: {
    group: 'retrieve',
    keywords: [
      'ai',
      '语义',
      '向量',
      '搜图',
      '以图搜图',
      '模型',
      '内容识别',
      'ai 助手',
      'deepseek',
      '摘要',
      'api key',
      '本地模型'
    ]
  },
  plugins: { group: 'automation', keywords: ['插件', '扩展', 'plugin'] },
  clip: { group: 'collect', keywords: ['剪藏', '浏览器', 'chrome', 'edge', '书签'] },
  developer: { group: 'system', keywords: ['开发者', '日志', '调试', 'devtools'] }
}

const requestedTab = typeof route.query.tab === 'string' ? route.query.tab : ''
const activeTab = ref(NAV.some((n) => n.id === requestedTab) ? requestedTab : 'general')
// D-04：拼音/繁简/同义词/拼写纠错开关
const searchAliasOn = ref(isSearchAliasEnabled())
function toggleSearchAlias(on: boolean): void {
  searchAliasOn.value = on
  setSearchAliasEnabled(on)
}
// D-18：本地搜索质量记录开关与摘要
const searchAnalyticsOn = ref(isSearchAnalyticsEnabled())
const searchAnalyticsStats = ref(getSearchAnalyticsSummary())
function toggleSearchAnalytics(on: boolean): void {
  searchAnalyticsOn.value = on
  setSearchAnalyticsEnabled(on)
  searchAnalyticsStats.value = getSearchAnalyticsSummary()
}
function resetSearchAnalytics(): void {
  clearSearchAnalytics()
  searchAnalyticsStats.value = getSearchAnalyticsSummary()
  useToast().success('搜索质量记录已清空')
}
watch(activeTab, (tab) => {
  if (tab === 'privacy') searchAnalyticsStats.value = getSearchAnalyticsSummary()
})
const activeNav = computed(() => NAV.find((n) => n.id === activeTab.value) ?? NAV[0]!)

const navQuery = ref('')
const filteredNav = computed(() => {
  const q = navQuery.value.trim().toLowerCase()
  if (!q) return NAV
  return NAV.filter((n) => {
    const meta = NAV_META[n.id]
    const haystack = [n.label, ...(meta?.keywords ?? [])].join(' ').toLowerCase()
    return haystack.includes(q)
  })
})

const navSections = computed(() => {
  if (navQuery.value.trim()) {
    return [
      { id: 'result', label: `搜索结果 · ${filteredNav.value.length}`, items: filteredNav.value }
    ]
  }
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: NAV.filter((n) => NAV_META[n.id]?.group === g.id)
  })).filter((g) => g.items.length > 0)
})

// A-02：最近使用（只记页签 id，最多 3 个；坏数据静默丢弃）
const RECENT_TABS_KEY = 'leaf.settings.recent-tabs'
function loadRecentTabs(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_TABS_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((id): id is string => typeof id === 'string' && NAV.some((n) => n.id === id))
      .slice(0, 3)
  } catch {
    return []
  }
}
const recentTabs = ref<string[]>(loadRecentTabs())
const recentNav = computed(() =>
  recentTabs.value
    .map((id) => NAV.find((n) => n.id === id))
    .filter((n): n is (typeof NAV)[number] => !!n)
)

function gotoTab(id: string): void {
  activeTab.value = id
  recentTabs.value = [id, ...recentTabs.value.filter((x) => x !== id)].slice(0, 3)
  try {
    localStorage.setItem(RECENT_TABS_KEY, JSON.stringify(recentTabs.value))
  } catch {
    /* localStorage 不可用时只是没有最近记录 */
  }
}

/** 设置页内定位（如“自动备份”在常用页中间，搜索/推荐卡片点进来要滚到位置） */
function gotoAnchor(tab: string, anchor: string): void {
  gotoTab(tab)
  void nextTick(() => document.getElementById(anchor)?.scrollIntoView({ block: 'center' }))
}

// ── 常用 · 外观（Eagle 主题色板形态；Leaf 为浅色 / 深色 / 跟随系统）──

const themeSwatches: Array<{ id: Theme; label: string; style: string }> = [
  { id: 'light', label: '浅色', style: 'background:#f5f5f5' },
  {
    id: 'dark',
    label: '深色',
    style: 'background:#1d1e21'
  },
  {
    id: 'auto',
    label: '跟随系统',
    style: 'background:linear-gradient(90deg,#f5f5f5 50%,#1d1e21 50%)'
  }
]

const onSelectTheme = async (id: Theme): Promise<void> => {
  await setTheme(id)
}

// ── 操控 · 双击文件（localStorage；PhotoGrid / PhotoListView 双击消费）──

const dblClickAction = ref<DoubleClickAction>(loadDoubleClickAction())

function setDblClickAction(v: DoubleClickAction): void {
  dblClickAction.value = v
  try {
    localStorage.setItem('leaf.pref.double-click-action', v)
  } catch {
    /* ignore */
  }
}

// ── 左栏 · 侧栏可见性（localStorage；LibraryPanel 消费）──

const SIDEBAR_VIS_KEY = 'leaf.sidebar-visibility'
const sidebarRows = [
  { key: 'unsorted', label: '未分类' },
  { key: 'untagged', label: '未标签' },
  { key: 'random', label: '随机模式' },
  { key: 'tag-manager', label: '标签管理' },
  { key: 'trash', label: '回收站' }
] as const
const sidebarRows2 = [
  { key: 'smartGroup', label: '智能文件夹组' },
  { key: 'folderGroup', label: '文件夹组' }
] as const
type SidebarVisKey = (typeof sidebarRows)[number]['key'] | (typeof sidebarRows2)[number]['key']
const sidebarVisibility = ref<Record<string, boolean>>(loadSidebarVisibility())
function loadSidebarVisibility(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(SIDEBAR_VIS_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}
/** 与 LibraryPanel.vis() 对齐：未设置即显示 */
function isSidebarVisible(key: SidebarVisKey): boolean {
  return sidebarVisibility.value[key] !== false
}
function setSidebarVisible(key: SidebarVisKey, v: boolean): void {
  sidebarVisibility.value = { ...sidebarVisibility.value, [key]: v }
  try {
    localStorage.setItem(SIDEBAR_VIS_KEY, JSON.stringify(sidebarVisibility.value))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('leaf:sidebar-visibility'))
}

// ── 快捷键速查（只读，与 docs/SHORTCUTS.md 同步；Eagle 分组列表形态）──

const shortcutGroups = [
  {
    name: '全局',
    rows: [
      { label: '命令面板', keys: '⌘ K' },
      { label: '聚焦搜索框', keys: '⌘ F' },
      { label: '跳到素材库', keys: '⌘ 1' },
      { label: '设置', keys: '⌘ ,' },
      { label: '开发者工具', keys: '⌥ ⌘ I' }
    ]
  },
  {
    name: '选择与导航',
    rows: [
      { label: '全选（当前视图）', keys: '⌘ A' },
      { label: '⌘ 点击 / Shift 点击', keys: '连选 / 范围连选' },
      { label: '移动高亮', keys: '↑ ↓ ← →' },
      { label: '预览高亮项', keys: 'Enter' },
      { label: '空格快速预览', keys: 'Space' },
      { label: '关预览 / 退选择', keys: 'Esc' },
      { label: '重命名选中项', keys: 'F2' },
      { label: '高级模式（检查器信息全展开）', keys: 'F8' }
    ]
  },
  {
    name: '文件',
    rows: [
      { label: '导入文件夹', keys: '⌘ O' },
      { label: '导入文件', keys: '⇧ ⌘ O' },
      { label: '新建智能收藏夹', keys: '⌥ ⌘ N' },
      { label: '创建副本（单选）', keys: '⌘ D' },
      { label: '复制文件路径', keys: '⌥ ⌘ C' },
      { label: '移入回收站', keys: '⌫' }
    ]
  },
  {
    name: '界面',
    rows: [
      { label: '显示/隐藏侧栏', keys: '⌘ B' },
      { label: '显示/隐藏筛选行', keys: '⇧ ⌘ F' },
      { label: '切换布局', keys: '⌘ \\' }
    ]
  }
]

const shortcutQuery = ref('')
// A-03：首启漏斗只读快照（进入设置页时读取；无上报）
const funnelState = readFunnel()
const funnelText = funnelSummary(funnelState)
// G-14：可配置全局快捷键（默认关闭；保存后主进程立即重注册）
const globalShortcuts = ref<{
  search: { enabled: boolean; accelerator: string }
  importFiles: { enabled: boolean; accelerator: string }
}>({
  search: { enabled: false, accelerator: 'CommandOrControl+Shift+K' },
  importFiles: { enabled: false, accelerator: 'CommandOrControl+Shift+I' }
})
const globalShortcutErrors = ref<Partial<Record<'search' | 'importFiles', string>>>({})
const globalShortcutBusy = ref(false)

async function loadGlobalShortcuts(): Promise<void> {
  try {
    globalShortcuts.value = await window.api.getGlobalShortcuts()
  } catch {
    /* 保留默认 */
  }
}

async function onSaveGlobalShortcuts(): Promise<void> {
  globalShortcutBusy.value = true
  try {
    const r = await window.api.setGlobalShortcuts(globalShortcuts.value)
    globalShortcutErrors.value = r.errors ?? {}
    if (r.ok) useToast().success('全局快捷键已保存')
    else useToast().warning('部分快捷键未注册，请按提示修改')
  } catch (e) {
    useToast().error('保存全局快捷键失败', { description: (e as Error).message })
  } finally {
    globalShortcutBusy.value = false
  }
}

// ── G-02：应用内快捷键改键（原生菜单动作 + 模块直达，共 38 项）──
interface ShortcutDefRow {
  id: string
  label: string
  group: string
  defaultAccelerator: string
}
const appShortcutDefs = ref<ShortcutDefRow[]>([])
const appShortcutValues = ref<Record<string, string>>({})
const appShortcutConflicts = ref<Array<{ key: string; ids: string[] }>>([])
const appShortcutError = ref('')
const appShortcutBusy = ref(false)

async function loadAppShortcuts(): Promise<void> {
  try {
    const cfg = await window.api.shortcuts.getConfig()
    appShortcutDefs.value = cfg.defs
    appShortcutValues.value = cfg.values
  } catch (e) {
    appShortcutError.value = (e as Error).message
  }
}

async function onSaveAppShortcuts(): Promise<void> {
  appShortcutBusy.value = true
  appShortcutError.value = ''
  try {
    const r = await window.api.shortcuts.setConfig(appShortcutValues.value)
    appShortcutConflicts.value = r.conflicts ?? []
    if (r.ok) {
      appShortcutValues.value = r.values
      useToast().success('快捷键已保存，菜单立即生效')
    } else {
      appShortcutError.value = r.error ?? '存在冲突或无法识别的按键'
      useToast().warning('快捷键未保存，请按提示修改')
    }
  } catch (e) {
    appShortcutError.value = (e as Error).message
  } finally {
    appShortcutBusy.value = false
  }
}

async function onResetAppShortcuts(): Promise<void> {
  const r = await window.api.shortcuts.resetConfig()
  appShortcutDefs.value = r.defs
  appShortcutValues.value = r.values
  appShortcutConflicts.value = []
  appShortcutError.value = ''
  useToast().success('已恢复默认快捷键')
}

async function onExportAppShortcuts(): Promise<void> {
  const r = await window.api.shortcuts.exportConfig()
  if (r.ok) useToast().success('快捷键配置已导出')
}

async function onImportAppShortcuts(): Promise<void> {
  const r = await window.api.shortcuts.importConfig()
  if (r.canceled) return
  if (r.ok) {
    await loadAppShortcuts()
    appShortcutConflicts.value = []
    appShortcutError.value = ''
    useToast().success('快捷键配置已导入')
  } else {
    appShortcutConflicts.value = r.conflicts ?? []
    appShortcutError.value = r.error ?? '导入失败：存在冲突'
  }
}
const filteredShortcutGroups = computed(() => {
  const q = shortcutQuery.value.trim().toLowerCase()
  if (!q) return shortcutGroups
  return shortcutGroups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => r.label.toLowerCase().includes(q))
    }))
    .filter((g) => g.rows.length > 0)
})

// ── 通知（localStorage；useNotifications 消费，含总开关）──

const notifyMaster = ref(loadNotifyMaster())
function loadNotifyMaster(): boolean {
  try {
    return localStorage.getItem('leaf.notify.master') !== '0'
  } catch {
    return true
  }
}
function setNotifyMaster(v: boolean): void {
  notifyMaster.value = v
  try {
    localStorage.setItem('leaf.notify.master', v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

function notifyToggle(kind: 'processing' | 'update'): boolean {
  return localStorage.getItem(`leaf.notify.${kind}`) !== '0'
}
// 子开关做成 ref：localStorage 非响应式，直接读会导致点击后勾选框不刷新
const notifyProcessing = ref(notifyToggle('processing'))
const notifyUpdate = ref(notifyToggle('update'))
function setNotify(kind: 'processing' | 'update', v: boolean): void {
  if (kind === 'processing') notifyProcessing.value = v
  else notifyUpdate.value = v
  try {
    localStorage.setItem(`leaf.notify.${kind}`, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

// ── 密码保护：前往素材库打开密码锁弹窗 ──

function goPrivacySettings(): void {
  actions.lockModalOpen.value = true
  router.push('/photos').catch(() => {})
}

// ── 自动导入（监控文件夹）──

const watchedFolders = ref<string[]>([])
// 主进程无 getEnabled，用 localStorage 影子值还原上次选择（默认开）
const watchedEnabled = ref(loadWatchedEnabled())
// C-14：重复导入策略（localStorage 记住；导入入口读取）
const importPolicy = ref<ImportDuplicatePolicy>(loadImportPolicy())
// B-13：回收站保留期（0 = 永久）
const trashRetentionDays = ref(loadTrashRetentionDays())

function setImportPolicy(v: ImportDuplicatePolicy): void {
  importPolicy.value = v
  saveImportPolicy(v)
}

async function setTrashRetention(v: number): Promise<void> {
  trashRetentionDays.value = v
  saveTrashRetentionDays(v)
  if (v > 0) {
    const purged = await window.api.photos.purgeOldTrash(v)
    if (purged.length > 0) {
      useToast().info(`已清理 ${purged.length} 个超过 ${v} 天的回收站素材`)
    }
  }
}

function loadWatchedEnabled(): boolean {
  try {
    return localStorage.getItem('leaf.watched-enabled') !== '0'
  } catch {
    return true
  }
}

async function loadWatchedFolders(): Promise<void> {
  try {
    watchedFolders.value = await window.api.watchedFolders.list()
  } catch {
    watchedFolders.value = []
  }
}

async function addWatchedFolder(): Promise<void> {
  try {
    const dirs = await window.api.photos.selectFolder()
    const folder = dirs[0]
    if (!folder) return
    watchedFolders.value = await window.api.watchedFolders.add(folder)
    useToast().success('已添加监控文件夹', { description: folder })
  } catch (error) {
    useToast().error('添加失败', { description: (error as Error).message })
  }
}

async function removeWatchedFolder(folder: string): Promise<void> {
  try {
    watchedFolders.value = await window.api.watchedFolders.remove(folder)
    useToast().success('已停止监控', { description: folder })
  } catch (error) {
    useToast().error('停止监控失败', { description: (error as Error).message })
  }
}

async function toggleWatchedEnabled(on: boolean): Promise<void> {
  const prev = watchedEnabled.value
  watchedEnabled.value = on
  try {
    localStorage.setItem('leaf.watched-enabled', on ? '1' : '0')
    await window.api.watchedFolders.setEnabled(on)
    useToast().success(on ? '自动导入已开启' : '自动导入已暂停')
  } catch (error) {
    watchedEnabled.value = prev
    try {
      localStorage.setItem('leaf.watched-enabled', prev ? '1' : '0')
    } catch {
      /* ignore */
    }
    useToast().error('切换失败', { description: (error as Error).message })
  }
}

// ── D-020：资源库存储（入库即拷贝）+ 丢失文件扫描迁移 ──
const storageMsg = ref('')
const scanningMissing = ref(false)
const migrating = ref(false)
/** 最近一次扫描得到的断链总数：决定「移入回收站」那颗按钮露不露 */
const missingTotal = ref(0)

async function onScanMissing(): Promise<void> {
  scanningMissing.value = true
  try {
    const r = await window.api.storage.scanMissing()
    if (!r.ok) {
      storageMsg.value = `扫描失败：${r.error ?? '未知错误'}`
      missingTotal.value = 0
      return
    }
    missingTotal.value = r.remaining ?? 0
    storageMsg.value =
      `扫描 ${r.scanned ?? 0} 个素材：本次新标记 ${r.missing ?? 0} 个丢失、恢复 ${r.restored ?? 0} 个；` +
      `当前共 ${missingTotal.value} 个断链。`
  } catch (error) {
    storageMsg.value = `扫描失败：${(error as Error).message}`
  } finally {
    scanningMissing.value = false
  }
}

/** B-15：批量重新定位——选目录后按文件名/大小匹配所有断链素材 */
async function onRelinkMissingFromFolder(): Promise<void> {
  migrating.value = true
  try {
    const r = await window.api.storage.relinkMissingFromFolder()
    if (!r.ok) {
      if (r.error !== '已取消') storageMsg.value = `重新定位失败：${r.error ?? '未知错误'}`
      return
    }
    const names = r.unmatchedNames?.slice(0, 5).join('、') ?? ''
    storageMsg.value =
      `已重新定位 ${r.matched ?? 0} 个，失败 ${r.failed ?? 0} 个，未匹配 ${r.unmatched ?? 0} 个。` +
      (names ? `\n未匹配示例：${names}` : '')
    missingTotal.value = Math.max(0, (r.unmatched ?? 0) + (r.failed ?? 0))
  } catch (error) {
    storageMsg.value = `重新定位失败：${(error as Error).message}`
  } finally {
    migrating.value = false
  }
}

/** 断链素材批量移入回收站：软删可还原，找回文件后仍可从回收站还原 + 重新定位 */
async function onMoveMissingToTrash(): Promise<void> {
  const n = missingTotal.value
  if (n === 0) return
  const ok = window.confirm(
    `将把 ${n} 个「文件已丢失」的素材移入回收站（软删，可还原）。\n\n` +
      '素材记录与标签、评分等元数据都保留在回收站里；日后从备份找回文件，' +
      '还原后再「重新定位」即可。不删除磁盘上的任何文件。'
  )
  if (!ok) {
    storageMsg.value = '已取消。'
    return
  }
  migrating.value = true
  try {
    const r = await window.api.storage.moveMissingToTrash()
    storageMsg.value = r.ok
      ? `已把 ${r.removed} 个丢失素材移入回收站。`
      : `操作失败：${r.error ?? '未知错误'}`
    missingTotal.value = 0
  } catch (error) {
    storageMsg.value = `操作失败：${(error as Error).message}`
  } finally {
    migrating.value = false
  }
}

async function onMigrate(dryRun: boolean): Promise<void> {
  migrating.value = true
  try {
    const r = await window.api.storage.migrateIntoLibrary(dryRun)
    if (!r.ok) {
      storageMsg.value = `迁移失败：${r.error ?? '未知错误'}`
      return
    }
    storageMsg.value = `扫描 ${r.scanned ?? 0} 个引用素材，已拷贝 ${r.copied ?? 0} 个入库（失败 ${r.failed ?? 0} 个）。`
  } catch (error) {
    storageMsg.value = `迁移失败：${(error as Error).message}`
  } finally {
    migrating.value = false
  }
}

// ── F17：库目录移动修复 ──

async function onRepairMovedLibrary(): Promise<void> {
  try {
    const dirs = await window.api.photos.selectFolder()
    const oldRoot = dirs[0]
    if (!oldRoot) return
    const dry = await window.api.storage.repairMovedLibrary(oldRoot, true)
    if (!dry.ok) {
      storageMsg.value = `修复失败：${dry.error}`
      return
    }
    if ((dry.repairable ?? 0) === 0) {
      storageMsg.value = `未找到可修复项（丢失 ${dry.missing ?? 0} 个素材，但都未在所选目录下找到对应文件）。请确认选择的是移动前的原库目录。`
      return
    }
    const ok = window.confirm(
      `在所选目录下找到 ${dry.repairable} 个丢失素材的对应文件（共丢失 ${dry.missing} 个）。\n将把引用路径批量改到当前资源库内的对应位置（元数据保留）。\n\n执行修复？`
    )
    if (!ok) {
      storageMsg.value = '已取消修复。'
      return
    }
    const r = await window.api.storage.repairMovedLibrary(oldRoot, false)
    storageMsg.value = r.ok
      ? `修复完成：已重新定位 ${r.repaired ?? 0} 个素材。`
      : `修复失败：${r.error}`
  } catch (error) {
    storageMsg.value = `修复失败：${(error as Error).message}`
  }
}

/** 迁移两段式确认：先干跑统计体积，确认后执行（F11） */
async function onMigrateConfirm(): Promise<void> {
  let first: Awaited<ReturnType<typeof window.api.storage.migrateIntoLibrary>>
  try {
    // 干跑阶段同样置 loading（审查 P3-59）：扫描大库可达数秒，按钮此前无反馈
    migrating.value = true
    first = await window.api.storage.migrateIntoLibrary(true)
  } catch (error) {
    storageMsg.value = `迁移失败：${(error as Error).message}`
    return
  } finally {
    migrating.value = false
  }
  if (!first.ok) {
    storageMsg.value = `迁移失败：${first.error ?? '未知错误'}`
    return
  }
  if ((first.candidates ?? 0) === 0) {
    storageMsg.value = `没有库外引用素材（共扫描 ${first.scanned ?? 0} 项），无需迁移。`
    return
  }
  const mb = ((first.totalSize ?? 0) / 1048576).toFixed(1)
  const ok = window.confirm(
    `将把 ${first.candidates} 个库外文件（约 ${mb} MB）拷贝入资源库 images/ 目录。\n原文件不会被删除，迁移后素材改用库内副本。\n\n继续迁移？`
  )
  if (!ok) {
    storageMsg.value = '已取消迁移。'
    return
  }
  await onMigrate(false)
}

// ── K-09：整库迁移向导（U 盘 / 移动硬盘）──
const migrationTarget = ref('')
const migrationName = ref('LeafLibrary-移动硬盘')
const migrationBusy = ref(false)
const migrationMsg = ref('')
const migrationProgress = ref<{
  phase: 'scan' | 'copy' | 'verify' | 'done'
  current: number
  total: number
  bytes: number
  totalBytes: number
  file?: string
} | null>(null)
const migratedLibraryId = ref('')
let offMigrationProgress: (() => void) | null = null

onMounted(() => {
  offMigrationProgress = window.api.libraries.onMigrationProgress((p) => {
    migrationProgress.value = p
  })
})
onBeforeUnmount(() => {
  offMigrationProgress?.()
  offMigrationProgress = null
})

async function pickMigrationTarget(): Promise<void> {
  try {
    const dir = await window.api.libraries.pickMigrationTarget()
    if (dir) migrationTarget.value = dir
  } catch (error) {
    migrationMsg.value = `选择目录失败：${(error as Error).message}`
  }
}

function migrationPercent(): number {
  const p = migrationProgress.value
  if (!p) return 0
  if (p.phase === 'verify' || p.phase === 'done') return 100
  if (p.phase === 'scan') return 0
  if (p.totalBytes > 0) return Math.min(99, Math.round((p.bytes / p.totalBytes) * 100))
  return p.total > 0 ? Math.min(99, Math.round((p.current / p.total) * 100)) : 0
}

async function runMigration(): Promise<void> {
  if (!migrationTarget.value) {
    migrationMsg.value = '请先选择目标文件夹（U 盘 / 移动硬盘上的空目录）'
    return
  }
  migrationBusy.value = true
  migrationMsg.value = ''
  migrationProgress.value = null
  try {
    const r = await window.api.libraries.migrateTo(
      migrationTarget.value,
      migrationName.value.trim() || 'LeafLibrary'
    )
    if (!r.ok) {
      migrationMsg.value = `迁移失败：${r.error ?? '未知错误'}`
      return
    }
    migratedLibraryId.value = r.entry?.id ?? ''
    const mb = (r.bytes / 1048576).toFixed(1)
    migrationMsg.value = `迁移完成：${r.files} 个文件 / ${mb} MB → ${r.path}\n数据库已做完整性检查；确认无误后可切换并重启。`
  } catch (error) {
    migrationMsg.value = `迁移失败：${(error as Error).message}`
  } finally {
    migrationBusy.value = false
  }
}

async function switchToMigrated(): Promise<void> {
  if (!migratedLibraryId.value) return
  if (!window.confirm('切换到迁移后的新库并重启 Leaf？原库不会被删除，可随时切回。')) return
  await window.api.libraries.switchTo(migratedLibraryId.value)
}

// ── F12：OCR 文字识别（图片内文字可搜索/可复制） ──

const ocrStatus = ref<{
  enabled: boolean
  pending: number
  ready: boolean
  languages: string[]
  minConfidence: number
  pendingTotal: number
} | null>(null)
const ocrBusy = ref(false)

/** D-12：与主进程 OcrService.OCR_LANGUAGE_OPTIONS 同序；设置页只做开关 */
const OCR_LANGUAGE_OPTIONS = [
  { id: 'chi_sim', label: '简体中文' },
  { id: 'chi_tra', label: '繁体中文' },
  { id: 'eng', label: 'English' },
  { id: 'jpn', label: '日本語' },
  { id: 'kor', label: '한국어' },
  { id: 'chi_sim_vert', label: '简体竖排' },
  { id: 'jpn_vert', label: '日文竖排' }
] as const

async function toggleOcrLanguage(id: string): Promise<void> {
  if (!ocrStatus.value) return
  const current = ocrStatus.value.languages
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
  if (next.length === 0) {
    useToast().warning('至少保留一种识别语言')
    return
  }
  try {
    ocrStatus.value = await window.api.photos.setOcrLanguages(next)
    useToast().success('识别语言已更新，下次识别生效')
  } catch (error) {
    useToast().error('更新识别语言失败', { description: (error as Error).message })
  }
}

async function changeOcrMinConfidence(event: Event): Promise<void> {
  const value = Number((event.target as HTMLSelectElement).value)
  try {
    ocrStatus.value = await window.api.photos.setOcrMinConfidence(value)
  } catch (error) {
    useToast().error('更新置信度阈值失败', { description: (error as Error).message })
  }
}

async function loadOcrStatus(): Promise<void> {
  try {
    ocrStatus.value = await window.api.photos.ocrStatus()
  } catch {
    ocrStatus.value = null
  }
}

async function toggleOcr(on: boolean): Promise<void> {
  try {
    ocrStatus.value = await window.api.photos.setOcrEnabled(on)
    useToast().success(on ? '文字识别已开启' : '文字识别已关闭')
  } catch (error) {
    useToast().error('切换失败', { description: (error as Error).message })
  }
}

async function runOcrAll(): Promise<void> {
  ocrBusy.value = true
  try {
    const r = await window.api.photos.runOcr()
    useToast().info(`已加入识别队列 ${r.queued} 张`, {
      description: '识别在后台低优先级进行，完成后即可按图片内文字搜索'
    })
  } catch (error) {
    useToast().error('加入识别队列失败', { description: (error as Error).message })
  } finally {
    ocrBusy.value = false
  }
}

// ── 文档正文抽取（officeparser，与 OCR 并列的第二条文本链路） ──

const docTextStatus = ref<{ enabled: boolean; pending: number; pendingTotal: number } | null>(null)
const docTextBusy = ref(false)

async function loadDocTextStatus(): Promise<void> {
  try {
    docTextStatus.value = await window.api.photos.docTextStatus()
  } catch {
    docTextStatus.value = null
  }
}

async function toggleDocText(on: boolean): Promise<void> {
  try {
    docTextStatus.value = await window.api.photos.setDocTextEnabled(on)
    useToast().success(on ? '正文抽取已开启' : '正文抽取已关闭')
  } catch (error) {
    useToast().error('切换失败', { description: (error as Error).message })
  }
}

async function runDocTextAll(): Promise<void> {
  docTextBusy.value = true
  try {
    const r = await window.api.photos.runDocText()
    useToast().info(`已加入抽取队列 ${r.queued} 个`, {
      description: '后台低优先级进行，完成后文档正文与图片内文字一样可全文搜索'
    })
  } catch (error) {
    useToast().error('加入抽取队列失败', { description: (error as Error).message })
  } finally {
    docTextBusy.value = false
  }
}

// ── G1：图文向量档（中文文搜图 / 找相似第二档 / 本地以图搜图的底座） ──

const vecStatus = ref<VectorStatus | null>(null)
/** 当前在跑的长任务：只用来把按钮按住，真进度从 status 轮询回来 */
const vecBusy = ref<'' | 'download' | 'index'>('')
/** 点了建索引却迟迟等不到第一次进度的宽限计数：超了按没在跑收尾，别永远转圈 */
let vecQuietTicks = 0
let vecTimer: number | undefined

const vecMb = (bytes: number): number => Math.round(bytes / 1024 / 1024)

async function loadVectorStatus(): Promise<void> {
  try {
    vecStatus.value = await window.api.vectors.status()
  } catch {
    // 主进程没起来/通道缺失时整块隐藏，而不是显示一排 0 让人以为坏了
    vecStatus.value = null
  }
}

/**
 * 轮询而不是推进度事件：下载是百 MB 级、建索引是万级条目，
 * 推事件要把回调穿过 IPC 再排队，而 UI 只关心"现在到哪了"，1.5s 粒度足够。
 */
function watchVectorProgress(): void {
  if (vecTimer !== undefined) return
  vecTimer = window.setInterval(async () => {
    await loadVectorStatus()
    const s = vecStatus.value
    const pr = s?.progress ?? null
    if (vecBusy.value === 'download') return
    // 三种「没在跑」要分开：刚点下去时 indexAll 还没回报第一次进度（pr 仍是 null），
    // 这时候当结束会把轮询停掉、按钮态清掉，后台任务反而看不见在跑。
    if (vecBusy.value === 'index' && pr === null && ++vecQuietTicks < 10) return
    const running = vecBusy.value === 'index' && pr !== null && pr.done < pr.total
    if (!running) {
      // 收尾必须放掉 vecBusy：只在点击的 catch 分支复位的话，
      // 一轮「补齐缺失」正常跑完按钮会永久停在 loading，只能切页重进才恢复
      vecBusy.value = ''
      vecQuietTicks = 0
      if (vecTimer !== undefined) {
        window.clearInterval(vecTimer)
        vecTimer = undefined
      }
    }
  }, 1500)
}

async function downloadVectorModel(): Promise<void> {
  vecBusy.value = 'download'
  try {
    const r = await window.api.vectors.download()
    if (r.ok) useToast().success('视觉模型已就绪', { description: '现在可以给全库建向量索引了' })
    else useToast().error('模型下载失败', { description: r.error ?? '' })
  } catch (error) {
    useToast().error('模型下载失败', { description: (error as Error).message })
  } finally {
    vecBusy.value = ''
    await loadVectorStatus()
  }
}

async function startIndex(rebuild: boolean): Promise<void> {
  vecBusy.value = 'index'
  vecQuietTicks = 0
  try {
    const r = await window.api.vectors.indexAll(rebuild)
    if (!r.ok) {
      useToast().info(r.error ?? '索引任务已在跑')
      return
    }
    watchVectorProgress()
  } catch (error) {
    useToast().error('启动索引失败', { description: (error as Error).message })
    vecBusy.value = ''
  }
}

async function cancelIndex(): Promise<void> {
  await window.api.vectors.cancelIndex()
  useToast().info('已请求停止索引')
}

async function clearVectors(): Promise<void> {
  const r = await window.api.vectors.clearVectors()
  useToast().info(`已清空 ${r.removed} 条向量`, { description: '模型文件保留，可重新建索引' })
  await loadVectorStatus()
}

async function removeVectorModel(): Promise<void> {
  await window.api.vectors.removeModel()
  useToast().info('模型文件已删除')
  await loadVectorStatus()
}

// ── F16：库定时备份 ──

const backupCfg = ref<{
  enabled: boolean
  intervalDays: number
  keep: number
  lastAt: number | null
  dir: string
} | null>(null)
const backupKeep = ref(10)
const backupRunning = ref(false)
const backupMsg = ref('')

async function loadBackupConfig(): Promise<void> {
  try {
    backupCfg.value = await window.api.backup.getConfig()
    backupKeep.value = backupCfg.value.keep
  } catch {
    backupCfg.value = null
  }
}

async function saveBackupConfig(patch: {
  enabled?: boolean
  intervalDays?: number
  keep?: number
}): Promise<void> {
  try {
    backupCfg.value = await window.api.backup.setConfig(patch)
    backupKeep.value = backupCfg.value.keep
  } catch (error) {
    useToast().error('备份设置保存失败', { description: (error as Error).message })
  }
}

function setBackupEnabled(on: boolean): void {
  void saveBackupConfig({ enabled: on })
  useToast().success(on ? '自动备份已开启' : '自动备份已关闭')
}

function setBackupInterval(days: number): void {
  void saveBackupConfig({ intervalDays: days })
}

function setBackupKeep(): void {
  if (!backupKeep.value || backupKeep.value < 1) backupKeep.value = 10
  void saveBackupConfig({ keep: backupKeep.value })
}

async function onBackupNow(): Promise<void> {
  backupRunning.value = true
  backupMsg.value = ''
  try {
    const r = await window.api.backup.runNow()
    if (r.ok) {
      const mode = r.encrypted ? '已用系统密钥加密' : '未加密（系统密钥环不可用）'
      backupMsg.value = `备份完成（${mode}）：${r.file}${r.sha256 ? ` · SHA256 ${r.sha256}` : ''}${r.warning ? ` · ${r.warning}` : ''}`
      notify({
        kind: 'update',
        title: '数据库备份完成',
        description: `${r.file}${r.encrypted ? ' · 已加密' : ''}`
      })
      await loadBackupConfig()
    } else {
      backupMsg.value = `备份失败：${r.error}`
      notify({ kind: 'update', title: '数据库备份失败', description: r.error ?? '未知错误' })
    }
  } finally {
    backupRunning.value = false
  }
}

function onOpenBackupDir(): void {
  void window.api.backup.openDir()
}

// I-04：整库导出/导入/恢复出厂（导入和清空由主进程二次确认后重启）
const dbBusy = ref<'export' | 'import' | 'reset' | 'snapshot' | 'restore' | null>(null)
const dbMsg = ref('')
const snapshotEstimate = ref<{ bytes: number; files: number } | null>(null)

async function loadSnapshotEstimate(): Promise<void> {
  try {
    const e = await window.api.backup.estimateSnapshot()
    snapshotEstimate.value = { bytes: e.bytes, files: e.files }
  } catch {
    snapshotEstimate.value = null
  }
}

async function onCreateSnapshot(): Promise<void> {
  dbBusy.value = 'snapshot'
  dbMsg.value = ''
  try {
    const r = await window.api.backup.createSnapshot()
    if (!r.created) dbMsg.value = '已取消创建快照'
    else {
      const mb = ((r.bytes ?? 0) / 1024 / 1024).toFixed(1)
      dbMsg.value = `库快照已创建：${r.dir}（${mb} MB，${r.files ?? 0} 个文件）`
    }
  } catch (error) {
    useToast().error('创建库快照失败', { description: (error as Error).message })
  } finally {
    dbBusy.value = null
  }
}

async function onRestoreSnapshot(): Promise<void> {
  dbBusy.value = 'restore'
  dbMsg.value = ''
  try {
    const r = await window.api.backup.restoreSnapshot()
    if (!r.restored) dbMsg.value = '已取消从快照恢复'
    else {
      dbMsg.value = `已从 ${r.dir ?? ''} 恢复，应用正在重启…（旧数据保留为 .pre-restore-*）`
    }
  } catch (error) {
    useToast().error('从快照恢复失败', { description: (error as Error).message })
  } finally {
    dbBusy.value = null
  }
}

async function onExportDb(): Promise<void> {
  dbBusy.value = 'export'
  dbMsg.value = ''
  try {
    const path = await window.api.backup.exportDb()
    dbMsg.value = path ? `数据库已导出：${path}` : '已取消导出'
  } catch (error) {
    useToast().error('数据库导出失败', { description: (error as Error).message })
  } finally {
    dbBusy.value = null
  }
}

async function onImportDb(): Promise<void> {
  dbBusy.value = 'import'
  dbMsg.value = ''
  try {
    const r = await window.api.backup.importDb()
    if (!r.imported) dbMsg.value = '已取消导入'
    else dbMsg.value = `已导入 ${r.filePath ?? ''}，应用正在重启…`
  } catch (error) {
    useToast().error('数据库导入失败', { description: (error as Error).message })
  } finally {
    dbBusy.value = null
  }
}

async function onFactoryReset(): Promise<void> {
  dbBusy.value = 'reset'
  dbMsg.value = ''
  try {
    const ok = await window.api.backup.factoryReset()
    dbMsg.value = ok ? '已确认清空，应用正在重启并重建空库…' : '已取消恢复出厂'
  } catch (error) {
    useToast().error('恢复出厂失败', { description: (error as Error).message })
  } finally {
    dbBusy.value = null
  }
}

// ── M-04：元数据清单导出/导入 ──
const metadataBusy = ref<'csv' | 'json' | 'import' | null>(null)
const metadataMsg = ref('')

async function onExportMetadata(format: 'csv' | 'json'): Promise<void> {
  metadataBusy.value = format
  metadataMsg.value = ''
  try {
    const r = await window.api.photos.exportMetadata({ format, scope: 'all' })
    metadataMsg.value = r.ok ? `已导出 ${r.count ?? 0} 条：${r.path ?? ''}` : r.error || '导出失败'
  } catch (error) {
    useToast().error('元数据导出失败', { description: (error as Error).message })
  } finally {
    metadataBusy.value = null
  }
}

async function onImportMetadata(): Promise<void> {
  metadataBusy.value = 'import'
  metadataMsg.value = ''
  try {
    const r = await window.api.photos.importMetadata()
    if (r.canceled) {
      metadataMsg.value = '已取消导入'
    } else if (!r.ok || !r.summary) {
      metadataMsg.value = r.error || '导入失败'
    } else {
      const s = r.summary
      metadataMsg.value =
        `更新 ${s.updated}/${s.total} 条（${r.strategy === 'fill-empty' ? '只补空值' : '覆盖清单值'}）` +
        `；未匹配 ${s.unmatched}，同名歧义 ${s.ambiguous}，无效 ${s.invalid}` +
        `，字段错误 ${s.fieldErrors}，写入失败 ${s.failed.length}`
      if (s.updated > 0) window.dispatchEvent(new CustomEvent('leaf:refresh-photos'))
    }
  } catch (error) {
    useToast().error('元数据导入失败', { description: (error as Error).message })
  } finally {
    metadataBusy.value = null
  }
}

// ── M-01 / M-02：Eagle 库导入与 eaglepack 导出 ──
const eagleBusy = ref<'import' | 'pack' | 'export' | null>(null)
const eagleMsg = ref('')
const eagleConflict = ref<'skip' | 'update'>('skip')
const eagleIncludeOriginals = ref(true)

async function onImportEagle(fromPack: boolean): Promise<void> {
  eagleBusy.value = fromPack ? 'pack' : 'import'
  eagleMsg.value = ''
  try {
    const picked = fromPack
      ? await window.api.photos.selectEaglePack()
      : await window.api.photos.selectFolder()
    if (!picked[0]) {
      eagleMsg.value = '已取消'
      return
    }
    const r = await window.api.photos.importEagle(picked[0], null, eagleConflict.value)
    eagleMsg.value =
      `新导入 ${r.imported}，更新 ${r.updated}，跳过 ${r.skipped}，缺原图 ${r.missing}，` +
      `结构异常 ${r.invalid}；新建文件夹 ${r.foldersCreated}，标注 ${r.annotations}`
    if (r.imported > 0 || r.updated > 0) {
      window.dispatchEvent(new CustomEvent('leaf:refresh-photos'))
    }
  } catch (error) {
    useToast().error('Eagle 导入失败', { description: (error as Error).message })
    eagleMsg.value = `导入失败：${(error as Error).message}`
  } finally {
    eagleBusy.value = null
  }
}

async function onExportEagle(): Promise<void> {
  eagleBusy.value = 'export'
  eagleMsg.value = ''
  try {
    const r = await window.api.photos.exportEagle({
      includeOriginals: eagleIncludeOriginals.value
    })
    if (r.canceled) {
      eagleMsg.value = '已取消导出'
    } else {
      const mb = (r.bytes / 1024 / 1024).toFixed(1)
      eagleMsg.value = `已导出 ${r.photos} 条（${mb} MB）：${r.path}${
        r.skippedMissing ? `；缺原图跳过 ${r.skippedMissing}` : ''
      }`
    }
  } catch (error) {
    useToast().error('Eagle 导出失败', { description: (error as Error).message })
    eagleMsg.value = `导出失败：${(error as Error).message}`
  } finally {
    eagleBusy.value = null
  }
}

// ── 截图设置（快捷键开关/格式/质量/保存路径/自动标签） ──
const screenshotSettings = ref<ScreenshotSettings | null>(null)

async function loadScreenshotSettings(): Promise<void> {
  try {
    screenshotSettings.value = await window.api.screenshot.getSettings()
  } catch (error) {
    useToast().error('读取截图设置失败', { description: (error as Error).message })
  }
}

async function patchScreenshot(patch: Partial<ScreenshotSettings>): Promise<void> {
  try {
    screenshotSettings.value = await window.api.screenshot.setSettings(patch)
  } catch (error) {
    // 主进程校验失败（如 saveDir 白名单）时回弹并明确提示（审查 P3-59）
    useToast().error('保存截图设置失败', { description: (error as Error).message })
    await loadScreenshotSettings()
  }
}

async function onPickScreenshotDir(): Promise<void> {
  // photos:selectFolder 返回路径数组，取第一个
  const dirs = await window.api.photos.selectFolder()
  if (dirs && dirs[0]) await patchScreenshot({ saveDir: dirs[0] })
}

// ── F8：剪贴板常驻监听自动导入 ──

const clipboardWatchEnabled = ref(false)
const clipboardWatchPaused = ref(false)
const clipboardExcludedApps = ref('')
const clipboardExcludedBusy = ref(false)

async function loadClipboardWatch(): Promise<void> {
  try {
    const state = await window.api.clipboardWatch.getState()
    clipboardWatchEnabled.value = state.enabled
    clipboardWatchPaused.value = state.paused
    clipboardExcludedApps.value = await window.api.clipboardWatch.getExcludedApps()
  } catch {
    clipboardWatchEnabled.value = false
    clipboardWatchPaused.value = false
  }
}

async function saveClipboardExcludedApps(): Promise<void> {
  clipboardExcludedBusy.value = true
  try {
    clipboardExcludedApps.value = await window.api.clipboardWatch.setExcludedApps(
      clipboardExcludedApps.value
    )
    useToast().success('排除应用已保存')
  } catch (error) {
    useToast().error('保存失败', { description: (error as Error).message })
  } finally {
    clipboardExcludedBusy.value = false
  }
}

async function toggleClipboardWatch(on: boolean): Promise<void> {
  const prev = clipboardWatchEnabled.value
  clipboardWatchEnabled.value = on
  try {
    await window.api.clipboardWatch.setEnabled(on)
    useToast().success(on ? '剪贴板监听已开启' : '剪贴板监听已关闭', {
      description: on ? '复制文件或图片会自动入库' : undefined
    })
  } catch (error) {
    clipboardWatchEnabled.value = prev
    useToast().error('切换失败', { description: (error as Error).message })
  }
}

async function toggleClipboardPaused(paused: boolean): Promise<void> {
  const prev = clipboardWatchPaused.value
  clipboardWatchPaused.value = paused
  try {
    const state = await window.api.clipboardWatch.setPaused(paused)
    clipboardWatchPaused.value = state.paused
    useToast().info(paused ? '已暂停剪贴板导入' : '已继续剪贴板导入', {
      description: paused ? '暂停期间复制的内容不会补导入' : undefined
    })
  } catch (error) {
    clipboardWatchPaused.value = prev
    useToast().error('切换失败', { description: (error as Error).message })
  }
}

// ── AI 助手（DeepSeek 文本模型，D-017）──

const aiCfg = ref<Awaited<ReturnType<typeof window.api.ai.config>> | null>(null)
const aiKeyInput = ref('')
const aiBusy = ref(false)
const aiTest = ref('')
// 视觉打标（M3）：与文本档共用 ai.config 一次拉回
const visionModelInput = ref('')
const visionEndpointInput = ref('')
const visionEnabledInput = ref(false)
/** E-09：入库自动视觉打标（按库 opt-in） */
const autoVisionInput = ref(false)
const visionBusy = ref(false)
const visionTest = ref('')
/** E-12：AI 描述写入策略 */
const descPolicy = ref<'empty-only' | 'overwrite' | 'append' | 'keep'>('empty-only')
const descPolicyBusy = ref(false)
/** E-11：AI 标签去污策略 */
const tagBlacklistText = ref('')
const tagSynonymsText = ref('')
const tagMinConfidence = ref(0.55)
const tagMaxPerPhoto = ref(6)
const tagPolicyBusy = ref(false)
/** E-05：AI 用量/成本 */
const aiUsage = ref<Awaited<ReturnType<typeof window.api.ai.usage>> | null>(null)
const priceIn = ref(0)
const priceOut = ref(0)
const aiBudget = ref(0)
const aiLocalOnly = ref(false)
const localModels = ref<
  Array<{
    id: string
    name: string
    endpoint: string
    available: boolean
    models: string[]
    error?: string
  }>
>([])
const probingLocalModels = ref(false)
const probedLocalModels = ref(false)
const pullingLocalModel = ref(false)
type AiTextProviderId = 'deepseek' | 'openai' | 'ollama' | 'lmstudio'
const textProvider = ref<AiTextProviderId>('deepseek')
const localTextModel = ref('qwen2.5:3b')
const textFallback = ref(false)
/** E-02：当前 provider 的端点/模型/单价（切换 provider 时从 registry 回填） */
const textEndpointInput = ref('')
const textModelInput = ref('')
const textPriceIn = ref(0)
const textPriceOut = ref(0)
const textProviderBusy = ref(false)
const usageBusy = ref(false)

async function loadDescPolicy(): Promise<void> {
  try {
    descPolicy.value = await window.api.ai.getDescriptionPolicy()
  } catch {
    descPolicy.value = 'empty-only'
  }
}

async function onSaveDescPolicy(): Promise<void> {
  descPolicyBusy.value = true
  const r = await window.api.ai.setDescriptionPolicy(descPolicy.value)
  if (r.ok) useToast().success('描述写入策略已保存')
  else useToast().error('保存失败', { description: r.error })
  descPolicyBusy.value = false
}

/** E-11：AI 标签策略回填（同义词一行一条「旧名=保留名」） */
async function loadTagPolicy(): Promise<void> {
  try {
    const p = await window.api.ai.getTagPolicy()
    tagBlacklistText.value = p.blacklist.join('\n')
    tagSynonymsText.value = Object.entries(p.synonyms)
      .map(([from, to]) => `${from}=${to}`)
      .join('\n')
    tagMinConfidence.value = p.minConfidence
    tagMaxPerPhoto.value = p.maxPerPhoto
  } catch {
    tagBlacklistText.value = ''
    tagSynonymsText.value = ''
    tagMinConfidence.value = 0.55
    tagMaxPerPhoto.value = 6
  }
}

async function onSaveTagPolicy(): Promise<void> {
  const blacklist = tagBlacklistText.value
    .split(/[\n,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const synonyms: Record<string, string> = {}
  for (const line of tagSynonymsText.value.split('\n')) {
    const [from, to] = line.split(/[=＝]/)
    if (from?.trim() && to?.trim()) synonyms[from.trim()] = to.trim()
  }
  tagPolicyBusy.value = true
  const r = await window.api.ai.setTagPolicy({
    blacklist,
    synonyms,
    minConfidence: Number(tagMinConfidence.value),
    maxPerPhoto: Number(tagMaxPerPhoto.value)
  })
  if (r.ok) useToast().success('AI 标签策略已保存')
  else useToast().error('保存失败', { description: r.error })
  tagPolicyBusy.value = false
}

async function loadAiConfig(): Promise<void> {
  try {
    aiCfg.value = await window.api.ai.config()
    // 视觉档（M3）与文本档同源回填：每次进设置页都以主进程配置为准
    visionModelInput.value = aiCfg.value.vision.model
    visionEndpointInput.value = aiCfg.value.vision.endpoint
    visionEnabledInput.value = aiCfg.value.vision.enabled
    autoVisionInput.value = aiCfg.value.autoVisionOnImport
    textProvider.value = aiCfg.value.text.provider
    localTextModel.value = aiCfg.value.text.kind === 'local' ? aiCfg.value.text.model : 'qwen2.5:3b'
    textFallback.value = aiCfg.value.text.fallback
    textEndpointInput.value = aiCfg.value.text.endpoint
    textModelInput.value = aiCfg.value.text.model
    textPriceIn.value = aiCfg.value.text.pricing.inputPerMillion
    textPriceOut.value = aiCfg.value.text.pricing.outputPerMillion
    aiLocalOnly.value = await window.api.ai.localOnly()
    await loadAiUsage()
  } catch {
    aiCfg.value = null
  }
}

async function loadAiUsage(): Promise<void> {
  try {
    aiUsage.value = await window.api.ai.usage()
    priceIn.value = aiUsage.value.pricing.inputPerMillion
    priceOut.value = aiUsage.value.pricing.outputPerMillion
    aiBudget.value = aiUsage.value.budgetCny
  } catch {
    aiUsage.value = null
  }
}

async function onSaveAiPricing(): Promise<void> {
  usageBusy.value = true
  const r = await window.api.ai.setPricing({
    inputPerMillion: Number(priceIn.value) || 0,
    outputPerMillion: Number(priceOut.value) || 0
  })
  if (r.ok) {
    useToast().success('单价已保存，成本为估算值')
    await loadAiUsage()
  } else {
    useToast().error('保存失败', { description: r.error })
  }
  usageBusy.value = false
}

async function onSaveAiBudget(): Promise<void> {
  usageBusy.value = true
  const r = await window.api.ai.setBudget(Number(aiBudget.value) || 0)
  if (r.ok) {
    useToast().success(aiBudget.value > 0 ? '预算上限已保存' : '已取消预算上限')
    await loadAiUsage()
  } else {
    useToast().error('保存失败', { description: r.error })
  }
  usageBusy.value = false
}

async function onToggleLocalOnly(): Promise<void> {
  const r = await window.api.ai.setLocalOnly(aiLocalOnly.value)
  if (r.ok) {
    useToast().success(
      aiLocalOnly.value ? '已开启仅本地处理，远程 AI 调用停用' : '已允许远程 AI 调用'
    )
  }
}

async function onProbeLocalModels(): Promise<void> {
  probingLocalModels.value = true
  try {
    localModels.value = await window.api.ai.probeLocalModels()
    probedLocalModels.value = true
    const available = localModels.value.filter((p) => p.available)
    if (available.length) {
      useToast().success(`检测到 ${available.length} 个本地服务`)
    } else {
      useToast().info('未检测到本地模型服务', {
        description: '启动 Ollama / LM Studio / llama.cpp 后再试'
      })
    }
  } finally {
    probingLocalModels.value = false
  }
}

/**
 * E-04：Ollama 推荐模型一键拉取。下载体积通常 1–2GB，先确认；
 * 请求期间按钮 loading，完成后重探测刷新模型列表。
 */
async function onPullLocalModel(): Promise<void> {
  if (
    !window.confirm(
      '将从 Ollama 拉取 qwen2.5:3b（约 2GB，取决于网络）。下载期间可继续使用应用，完成后会自动刷新列表。继续？'
    )
  )
    return
  pullingLocalModel.value = true
  try {
    const r = await window.api.ai.pullLocalModel()
    if (r.ok) {
      useToast().success(`模型已就绪：${r.model}`)
      await onProbeLocalModels()
    } else {
      useToast().error('拉取模型失败', { description: r.error })
    }
  } finally {
    pullingLocalModel.value = false
  }
}

async function onUseLocalText(p: { endpoint: string; models: string[] }): Promise<void> {
  const model = p.models[0] || localTextModel.value || 'qwen2.5:3b'
  const r = await window.api.ai.setTextConfig({
    provider: 'ollama',
    endpoint: p.endpoint,
    model,
    fallback: textFallback.value
  })
  if (r.ok) {
    textProvider.value = 'ollama'
    localTextModel.value = model
    await loadAiConfig()
    useToast().success(`文本任务已切到本地：${model}`, {
      description: '远程 Key 不再用于文本；视觉仍按视觉档配置'
    })
  } else {
    useToast().error('切换本地文本失败', { description: r.error })
  }
}

/** E-02：从 registry 切 provider；端点/模型/单价按该 provider 上次保存值回填 */
async function onSelectTextProvider(id: AiTextProviderId): Promise<void> {
  const p = aiCfg.value?.textProviders.find((x) => x.provider === id)
  const r = await window.api.ai.setTextConfig({
    provider: id,
    endpoint: p?.endpoint,
    model: p?.model,
    priceInput: p?.pricing.inputPerMillion,
    priceOutput: p?.pricing.outputPerMillion,
    fallback: textFallback.value
  })
  if (r.ok) {
    await loadAiConfig()
    useToast().success(`文本任务已切到 ${p?.label ?? id}`)
  } else {
    useToast().error('切换 provider 失败', { description: r.error })
  }
}

/** E-02：保存当前 provider 的端点、模型与单价 */
async function onSaveTextProvider(): Promise<void> {
  textProviderBusy.value = true
  const r = await window.api.ai.setTextConfig({
    provider: textProvider.value,
    endpoint: textEndpointInput.value,
    model: textModelInput.value,
    priceInput: textPriceIn.value,
    priceOutput: textPriceOut.value,
    fallback: textFallback.value
  })
  if (r.ok) {
    await loadAiConfig()
    useToast().success('文本 provider 配置已保存')
  } else {
    useToast().error('保存失败', { description: r.error })
  }
  textProviderBusy.value = false
}

async function onUseDeepSeekText(): Promise<void> {
  const r = await window.api.ai.setTextConfig({ provider: 'deepseek' })
  if (r.ok) {
    textProvider.value = 'deepseek'
    await loadAiConfig()
    useToast().success('文本任务已切回 DeepSeek')
  } else {
    useToast().error('切换失败', { description: r.error })
  }
}

async function onToggleTextFallback(on: boolean): Promise<void> {
  const r = await window.api.ai.setTextConfig({
    provider: textProvider.value,
    endpoint: textEndpointInput.value,
    model: textModelInput.value,
    fallback: on
  })
  if (r.ok) {
    textFallback.value = on
  } else {
    useToast().error('保存回退设置失败', { description: r.error })
  }
}

async function onClearAiUsage(): Promise<void> {
  usageBusy.value = true
  await window.api.ai.clearUsage()
  await loadAiUsage()
  usageBusy.value = false
  useToast().success('AI 用量记录已清空')
}

async function onSaveAiKey(): Promise<void> {
  aiBusy.value = true
  aiTest.value = ''
  const r = await window.api.ai.setKey(aiKeyInput.value, textProvider.value)
  if (r.ok) {
    aiKeyInput.value = ''
    useToast().success('已保存 API Key', { description: '经系统密钥环加密存本机' })
    await loadAiConfig()
  } else {
    useToast().error('保存失败', { description: r.error })
  }
  aiBusy.value = false
}

async function onTestAi(): Promise<void> {
  aiBusy.value = true
  const r = await window.api.ai.test()
  aiTest.value = r.ok ? `模型回复：${r.text.trim().slice(0, 40)}` : `失败：${r.error}`
  aiBusy.value = false
}

async function onClearAiKey(): Promise<void> {
  const r = await window.api.ai.clearKey(textProvider.value)
  if (r.ok) {
    aiTest.value = ''
    useToast().success('已清除 API Key')
    await loadAiConfig()
  } else {
    useToast().error('清除失败', { description: r.error })
  }
}

// ── AI 助手 · 视觉打标（M3 看图工作流：OpenAI 兼容端点 + DeepSeek 预设）──

async function onSaveVision(): Promise<void> {
  visionBusy.value = true
  visionTest.value = ''
  const r = await window.api.ai.setVisionConfig({
    model: visionModelInput.value,
    endpoint: visionEndpointInput.value,
    enabled: visionEnabledInput.value
  })
  if (r.ok) {
    // E-09：自动打标依赖视觉档，与配置一起保存；关掉视觉档时强制关自动打标
    await window.api.ai.setAutoVision(visionEnabledInput.value && autoVisionInput.value)
    autoVisionInput.value = visionEnabledInput.value && autoVisionInput.value
    useToast().success('已保存视觉打标配置', {
      description: '图片只以库内缩略图出库（≤768px / 200KB），原图不出库'
    })
    await loadAiConfig()
  } else {
    useToast().error('保存失败', { description: r.error })
  }
  visionBusy.value = false
}

async function onTestVision(): Promise<void> {
  visionBusy.value = true
  const r = await window.api.ai.testVision()
  visionTest.value = r.ok ? `视觉模型回复：${r.text.trim().slice(0, 40)}` : `失败：${r.error}`
  visionBusy.value = false
}

// ── 插件 ──

const plugins = ref<InstalledPlugin[]>([])
async function loadPlugins(): Promise<void> {
  try {
    plugins.value = await window.api.plugins.list()
  } catch {
    plugins.value = []
  }
}

// ── 剪藏服务 ──

const clipRunning = ref(false)
const clipPort = ref<number | null>(null)
const clipToken = ref<string | null>(null)
const clipShowToken = ref(false)
const clipRegenerating = ref(false)
const clipAudit = ref<ClipAudit>({ events: [], clients: [] })
const clipRecentEvents = computed(() => clipAudit.value.events.slice(0, 5))

// I-10：scoped token（最小权限 / 过期 / 撤销）
type ClipScope = 'read' | 'write' | 'import' | 'organize'
interface ClipTokenView {
  id: string
  name: string
  scopes: ClipScope[]
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
  revokedAt: number | null
  expired: boolean
}
const clipTokens = ref<ClipTokenView[]>([])
const clipTokenName = ref('')
const clipTokenScopes = ref<ClipScope[]>(['read'])
const clipTokenDays = ref<number | null>(30)
const clipCreating = ref(false)
const clipNewToken = ref<string | null>(null)
const clipScopeOptions: Array<{ id: ClipScope; label: string; description: string }> = [
  { id: 'read', label: '读取', description: '搜索、看图、统计、文件夹/标签清单' },
  { id: 'write', label: '写元数据', description: '加/删标签、评分、描述、书签' },
  { id: 'import', label: '导入', description: '按路径导入、网页剪藏' },
  { id: 'organize', label: '整理', description: '建夹、移动、删除进回收站、撤销' }
]

function toggleClipScope(scope: ClipScope): void {
  if (scope === 'read') return
  clipTokenScopes.value = clipTokenScopes.value.includes(scope)
    ? clipTokenScopes.value.filter((s) => s !== scope)
    : [...clipTokenScopes.value, scope]
}

async function loadClipTokens(): Promise<void> {
  try {
    clipTokens.value = await window.api.photos.clipServer.listTokens()
  } catch {
    /* ignore */
  }
}

async function onCreateClipToken(): Promise<void> {
  clipCreating.value = true
  try {
    const created = await window.api.photos.clipServer.createToken({
      name: clipTokenName.value,
      scopes: clipTokenScopes.value,
      expiresInDays: clipTokenDays.value
    })
    clipNewToken.value = created.token
    clipTokenName.value = ''
    clipTokenScopes.value = ['read']
    await loadClipTokens()
    useToast().success('Token 已创建', { description: '明文只显示这一次，请立即复制' })
  } catch (e) {
    useToast().error('创建失败', { description: (e as Error).message })
  } finally {
    clipCreating.value = false
  }
}

async function onRevokeClipToken(id: string): Promise<void> {
  try {
    await window.api.photos.clipServer.revokeToken(id)
    await loadClipTokens()
    useToast().success('Token 已撤销')
  } catch (e) {
    useToast().error('撤销失败', { description: (e as Error).message })
  }
}

const clipTokenMasked = computed(() => {
  if (!clipToken.value) return '—'
  if (clipShowToken.value) return clipToken.value
  return `${clipToken.value.slice(0, 6)}••••••${clipToken.value.slice(-4)}`
})

const clipServiceUrl = computed(() =>
  clipPort.value != null && clipToken.value
    ? `http://localhost:${clipPort.value}/?token=${clipToken.value}`
    : ''
)

async function loadClipConfig(): Promise<void> {
  try {
    const cfg = await window.api.photos.clipServer.getConfig()
    clipRunning.value = cfg.running
    clipPort.value = cfg.port
    clipToken.value = cfg.token
    clipAudit.value = await window.api.photos.clipServer.getAudit()
    await loadClipTokens()
  } catch {
    /* ignore */
  }
}

async function onRegenerateClipToken(): Promise<void> {
  clipRegenerating.value = true
  try {
    const next = await window.api.photos.clipServer.regenerateToken()
    clipToken.value = next.token
    useToast().success('Token 已重新生成', { description: '请在浏览器扩展中同步更新' })
  } catch {
    useToast().error('重新生成失败')
  } finally {
    clipRegenerating.value = false
  }
}

function copyClipField(value: string, label: string): void {
  void navigator.clipboard.writeText(value).then(() => {
    useToast().success(`${label}已复制`)
  })
}

// ── 开发者选项：数据目录 / 日志 ──

const appVersion = ref('—')
const systemInfo = ref<SystemInfo | null>(null)

// H-11：本地性能面板（点刷新才采样，不常驻轮询）
interface PerfStatsView {
  generatedAt: number
  rssBytes: number
  heapUsedBytes: number
  heapTotalBytes: number
  externalBytes: number
  cpuPercent: number
  dbBytes: number
  walBytes: number
  photoCount: number
}
const perfStats = ref<PerfStatsView | null>(null)
const perfLoading = ref(false)

// F-08：FFmpeg 能力（首次进设置页探测一次，可手动重探）
interface FfmpegInfoView {
  path: string
  version: string | null
  av1Decode: boolean
  av1Encode: boolean
  hdrTonemap: boolean
  error?: string
}
const ffmpegInfo = ref<FfmpegInfoView | null>(null)
async function loadFfmpegInfo(): Promise<void> {
  try {
    ffmpegInfo.value = await window.api.system.ffmpegInfo()
  } catch {
    ffmpegInfo.value = null
  }
}

function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024).toFixed(0)} KB`
}

async function loadPerfStats(): Promise<void> {
  perfLoading.value = true
  try {
    perfStats.value = await window.api.system.getPerfStats()
  } catch (e) {
    useToast().error('读取性能数据失败', { description: (e as Error).message })
  } finally {
    perfLoading.value = false
  }
}

const onOpenDataDir = (): void => {
  if (systemInfo.value?.userDataPath) {
    void window.api.system.openPath(systemInfo.value.userDataPath)
  }
}

const telemetryMode = ref<TelemetryMode>('local')

const telemetryOptions: Array<{ id: TelemetryMode; label: string; description: string }> = [
  { id: 'local', label: '本地', description: '错误日志保存到本机 SQLite，重启可清。' },
  { id: 'off', label: '关闭', description: '只保留内存 ring buffer，重启即清零。' },
  { id: 'remote', label: '远程（1.0 暂未启用）', description: '当前等同本地。' }
]

const onSelectTelemetry = async (id: TelemetryMode): Promise<void> => {
  const prev = telemetryMode.value
  telemetryMode.value = id
  try {
    telemetryMode.value = await window.api.log.setMode(id)
  } catch (e) {
    console.warn('[SettingsView] setMode failed:', e)
    telemetryMode.value = prev
  }
}

// I-13：导出前先看计数 + 最近几条脱敏样本，再决定是否只导错误
const logPreviewOpen = ref(false)
const logPreview = ref<LogPreview | null>(null)
const logOnlyErrors = ref(false)

const onOpenLogPreview = async (): Promise<void> => {
  try {
    logPreview.value = await window.api.log.preview()
    logOnlyErrors.value = false
    logPreviewOpen.value = true
  } catch (e) {
    useToast().error('读取日志失败', { description: (e as Error).message })
  }
}

const onExportLogs = async (): Promise<void> => {
  try {
    await window.api.log.export({ onlyErrors: logOnlyErrors.value })
    logPreviewOpen.value = false
  } catch (e) {
    useToast().error('导出日志失败', { description: (e as Error).message })
  }
}

const onExportDiagnostics = async (): Promise<void> => {
  try {
    await window.api.log.exportDiagnostics()
  } catch (e) {
    useToast().error('诊断包导出失败', { description: (e as Error).message })
  }
}

// I-14：本地崩溃报告（默认关，只写 userData/crashes，不上传）
const crashReporting = ref(false)
const crashCount = ref(0)

async function loadCrashSettings(): Promise<void> {
  try {
    crashReporting.value = await window.api.log.getCrashReporting()
    crashCount.value = (await window.api.log.listCrashes()).length
  } catch {
    // ignore
  }
}

async function onToggleCrashReporting(enabled: boolean): Promise<void> {
  try {
    crashReporting.value = await window.api.log.setCrashReporting(enabled)
    useToast().success(enabled ? '已开启本地崩溃报告' : '已关闭本地崩溃报告')
  } catch (e) {
    useToast().error('保存失败', { description: (e as Error).message })
  }
}

async function onOpenCrashDir(): Promise<void> {
  try {
    await window.api.log.openCrashDir()
  } catch (e) {
    useToast().error('打开崩溃目录失败', { description: (e as Error).message })
  }
}

// ── 自动更新 ──

const updateStatus = ref<UpdateStatus>('idle')
const updateVersion = ref<string>('')
const updateProgress = ref<number>(0)
const updateError = ref<string>('')
const updateChannel = ref<'stable' | 'beta'>('stable')

async function loadUpdateChannel(): Promise<void> {
  try {
    updateChannel.value = await window.api.update.getChannel()
  } catch {
    updateChannel.value = 'stable'
  }
}

async function onSetUpdateChannel(): Promise<void> {
  const r = await window.api.update.setChannel(updateChannel.value)
  if (r.ok)
    useToast().success(`已切换到${updateChannel.value === 'beta' ? '测试版' : '稳定版'}通道`)
  else useToast().error('切换失败', { description: r.error })
}

let unsubscribe: (() => void) | null = null

/** Eagle 偏好窗口同款：Esc 关闭（层级裁决，审查 P2-34）：
 *  命令面板/模态叠加时 Esc 先关它们，不穿透到设置页 */
let escScope: symbol | null = null
const onKeydown = (e: KeyboardEvent): void => {
  if (e.key === 'Escape' && escScope && isEscTop(escScope)) goBack()
}

const onCheckUpdate = async (): Promise<void> => {
  await window.api.update.check()
}

const onDownload = async (): Promise<void> => {
  await window.api.update.download()
}

const onInstall = (): void => {
  window.api.update.install()
}

const statusText = (s: UpdateStatus): string => {
  switch (s) {
    case 'idle':
      return '未检查'
    case 'checking':
      return '检查中…'
    case 'available':
      return `有可用更新 v${updateVersion.value}`
    case 'not-available':
      return '已是最新版本'
    case 'downloading':
      return `下载中 ${updateProgress.value}%`
    case 'downloaded':
      return `已下载 v${updateVersion.value}，点击重启安装`
    case 'error':
      return `错误：${updateError.value}`
    default:
      return s
  }
}

const canCheck = (): boolean =>
  updateStatus.value === 'idle' ||
  updateStatus.value === 'not-available' ||
  updateStatus.value === 'error'
const canDownload = (): boolean => updateStatus.value === 'available'
const canInstall = (): boolean => updateStatus.value === 'downloaded'

/** K-07：更新失败/下载卡住时的兜底，不把用户困在自动更新里 */
function openUpdateDownload(): void {
  void window.api.system.openExternal(
    'https://github.com/zhangzhengyang27/leaf-library/releases/latest'
  )
}

// ── 底部操作条（Eagle「保存设置 / 应用」；Leaf 即改即存）──

function onSaveSettings(): void {
  useToast().success('设置已保存', { description: 'Leaf 的设置为即改即存' })
}

onMounted(() => {
  void loadVectorStatus()
  void loadDescPolicy()
  void loadTagPolicy()
  void loadUpdateChannel()
  void loadGlobalShortcuts()
  void loadAppShortcuts()
  void loadPerfStats()
  void loadFfmpegInfo()
  // 订阅必须在任何 await 之前同步注册：若组件在 IPC 期间被卸载，
  // onBeforeUnmount 先执行时这些句柄仍是 null，会造成监听器泄漏
  unsubscribe = window.api.update.onEvent((e: UpdateEvent) => {
    updateStatus.value = e.status
    updateError.value = e.error ?? ''
    if (e.version) updateVersion.value = e.version
    if (e.progress) updateProgress.value = Math.round(e.progress.percent)
  })
  window.api.update
    .getStatus()
    .then((s) => (updateStatus.value = s))
    .catch(() => {
      /* ignore */
    })
  window.addEventListener('keydown', onKeydown)
  // 设置页入 Esc 栈（审查 P2-34）：叠加的模态/命令面板在其上层，Esc 先关它们
  escScope = pushEscScope()

  void loadInitialData()
})

async function loadInitialData(): Promise<void> {
  await loadClipConfig()
  await loadWatchedFolders()
  void loadClipboardWatch()
  void loadOcrStatus()
  void loadDocTextStatus()
  void loadBackupConfig()
  void loadSnapshotEstimate()
  void loadScreenshotSettings()
  void loadCrashSettings()
  try {
    appVersion.value = await window.api.update.getCurrentVersion()
  } catch {
    /* ignore */
  }
  try {
    systemInfo.value = await window.api.system.info()
  } catch {
    /* ignore */
  }
  await loadPlugins()
  await loadAiConfig()
  try {
    telemetryMode.value = await window.api.log.getMode()
  } catch {
    /* ignore */
  }
}

onBeforeUnmount(() => {
  if (vecTimer !== undefined) {
    window.clearInterval(vecTimer)
    vecTimer = undefined
  }
  window.removeEventListener('keydown', onKeydown)
  unsubscribe?.()
  if (escScope) {
    popEscScope(escScope)
    escScope = null
  }
})
</script>

<template>
  <!-- Eagle 偏好设置窗口复刻：居中 840×650 卡片 + 半透明遮罩 -->
  <div class="fixed inset-0 z-40 grid place-items-center bg-black/50 p-6" @click.self="goBack">
    <div
      class="flex h-[min(650px,100%)] w-[840px] max-w-full overflow-hidden rounded-xl border border-line-default bg-surface-1 shadow-2xl"
    >
      <!-- ── 左侧导航 ── -->
      <aside class="flex w-[180px] shrink-0 flex-col bg-surface-0">
        <h1 class="px-4 pt-4 text-sm font-semibold text-fg-primary">偏好设置</h1>
        <div class="px-3 pb-2 pt-3">
          <div class="relative">
            <AppIcon
              icon="ic_search"
              :size="12"
              class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
            />
            <input
              v-model="navQuery"
              type="text"
              placeholder="搜索…"
              class="h-7 w-full rounded-md border border-line-subtle bg-surface-1 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none"
            />
          </div>
        </div>
        <nav class="app-scroll flex-1 overflow-y-auto px-2 pb-3">
          <!-- A-02：最近使用（搜索时隐藏，避免和结果抢位置） -->
          <template v-if="!navQuery.trim() && recentNav.length > 0">
            <p class="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wide text-fg-muted">
              最近使用
            </p>
            <button
              v-for="n in recentNav"
              :key="`recent-${n.id}`"
              type="button"
              class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
              :class="
                activeTab === n.id
                  ? 'bg-surface-active text-fg-primary'
                  : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
              "
              @click="gotoTab(n.id)"
            >
              <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
                n.glyph
              }}</span>
              <AppIcon
                v-else-if="n.icon"
                :icon="n.icon"
                :size="15"
                class="shrink-0 text-fg-secondary"
              />
              <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
            </button>
          </template>

          <template v-for="g in navSections" :key="g.id">
            <p class="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-fg-muted">
              {{ g.label }}
            </p>
            <button
              v-for="n in g.items"
              :key="n.id"
              type="button"
              class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
              :class="
                activeTab === n.id
                  ? 'bg-surface-active text-fg-primary'
                  : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
              "
              @click="gotoTab(n.id)"
            >
              <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
                n.glyph
              }}</span>
              <AppIcon
                v-else-if="n.icon"
                :icon="n.icon"
                :size="15"
                class="shrink-0 text-fg-secondary"
              />
              <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
            </button>
          </template>
          <p v-if="filteredNav.length === 0" class="px-2 py-1 text-[11px] text-fg-muted">
            无匹配的页签
          </p>
        </nav>
      </aside>

      <!-- ── 右侧内容 ── -->
      <section class="flex min-w-0 flex-1 flex-col">
        <header class="flex items-center justify-between px-5 pb-1 pt-4">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold text-fg-primary">{{ activeNav.label }}</h2>
          </div>
          <button
            type="button"
            class="flex size-6 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
            title="关闭偏好设置"
            aria-label="关闭偏好设置"
            @click="goBack"
          >
            <AppIcon icon="ic-modal-close" :size="12" />
          </button>
        </header>

        <div class="app-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-2">
          <!-- ════════ 常用 ════════ -->
          <template v-if="activeTab === 'general'">
            <!-- A-02：新用户最常见的三个去处，避免在 13 个页签里翻 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-2 text-xs font-medium text-fg-primary">推荐设置</h3>
              <p class="mb-3 text-[11px] leading-relaxed text-fg-muted">
                第一次使用？先看这三项；其余设置都可以保持默认。
              </p>
              <div class="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
                  @click="gotoTab('autoimport')"
                >
                  <span class="block text-[11px] font-medium text-fg-primary">导入与监控</span>
                  <span class="mt-0.5 block text-[10px] text-fg-muted">自动导入文件夹</span>
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
                  @click="gotoTab('ai')"
                >
                  <span class="block text-[11px] font-medium text-fg-primary">AI 与语义搜索</span>
                  <span class="mt-0.5 block text-[10px] text-fg-muted">模型 / 自动打标</span>
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-line-subtle bg-surface-1 px-3 py-2.5 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover"
                  @click="gotoAnchor('general', 'settings-backup')"
                >
                  <span class="block text-[11px] font-medium text-fg-primary">自动备份</span>
                  <span class="mt-0.5 block text-[10px] text-fg-muted">数据库定期备份</span>
                </button>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">外观</h3>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">主题</span>
                <div class="flex items-center gap-2.5">
                  <button
                    v-for="t in themeSwatches"
                    :key="t.id"
                    type="button"
                    class="size-[22px] rounded-md border transition-shadow duration-fast"
                    :class="
                      theme === t.id
                        ? 'border-brand-500 ring-1 ring-brand-500 ring-offset-2 ring-offset-surface-2'
                        : 'border-line-strong'
                    "
                    :style="t.style"
                    :title="t.label"
                    :aria-label="`主题：${t.label}`"
                    @click="onSelectTheme(t.id)"
                  />
                </div>
              </div>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">{{ t('settings.language') }}</span>
                <select
                  v-model="locale"
                  :title="t('settings.languageHint')"
                  class="h-7 w-32 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary"
                >
                  <option v-for="l in SUPPORTED_LOCALES" :key="l.code" :value="l.code">
                    {{ t(l.labelKey) }}
                  </option>
                </select>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">更新</h3>
              <div class="mb-2 flex items-center gap-2">
                <span class="text-xs text-fg-secondary">更新通道</span>
                <select
                  v-model="updateChannel"
                  class="h-7 rounded-md border border-line-default bg-surface-0 px-2 text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                  @change="onSetUpdateChannel"
                >
                  <option value="stable">稳定版</option>
                  <option value="beta">测试版（含 prerelease）</option>
                </select>
              </div>
              <div class="flex items-center justify-between gap-4 py-1.5">
                <div class="min-w-0">
                  <p class="text-xs text-fg-primary">自动更新 · Leaf v{{ appVersion }}</p>
                  <p class="mt-0.5 text-[11px] text-fg-tertiary">{{ statusText(updateStatus) }}</p>
                  <p
                    v-if="updateStatus === 'error' && updateError"
                    class="mt-0.5 text-[11px] text-danger-600"
                  >
                    {{ updateError }}
                  </p>
                  <UProgress
                    v-if="updateStatus === 'downloading'"
                    :value="updateProgress"
                    class="mt-2 max-w-60"
                  />
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <UButton
                    v-if="canCheck()"
                    size="sm"
                    variant="secondary"
                    :loading="updateStatus === 'checking'"
                    @click="onCheckUpdate"
                  >
                    {{ updateStatus === 'checking' ? '检查中…' : '检查更新' }}
                  </UButton>
                  <UButton v-if="canDownload()" size="sm" variant="primary" @click="onDownload">
                    下载
                  </UButton>
                  <UButton v-if="canInstall()" size="sm" variant="primary" @click="onInstall">
                    重启安装
                  </UButton>
                  <UButton
                    v-if="updateStatus === 'error'"
                    size="sm"
                    variant="ghost"
                    @click="openUpdateDownload"
                  >
                    手动下载
                  </UButton>
                </div>
              </div>
            </section>

            <!-- D-020：资源库存储（入库即拷贝，对齐 Eagle「拷贝进资源库」模型） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">资源库存储</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                导入即复制一份进资源库 images/ 目录，原文件不动；此后编辑、重命名、
                清空回收站都只作用于库内副本。更早以「引用」方式入库的素材可用下方
                「迁移引用文件入库…」批量拷入（会先给出条数与体积）。
              </p>
              <div class="mt-3 flex items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="scanningMissing"
                  @click="onScanMissing"
                >
                  扫描丢失文件
                </UButton>
                <UButton size="sm" variant="ghost" @click="onRepairMovedLibrary">
                  库目录已移动？修复…
                </UButton>
                <UButton
                  v-if="missingTotal > 0"
                  size="sm"
                  variant="secondary"
                  :loading="migrating"
                  @click="onRelinkMissingFromFolder"
                >
                  批量重新定位…
                </UButton>
                <!-- 只有扫出断链才出现：这条入口的存在意义就是处理那一堆 -->
                <UButton
                  v-if="missingTotal > 0"
                  size="sm"
                  variant="secondary"
                  :loading="migrating"
                  @click="onMoveMissingToTrash"
                >
                  把 {{ missingTotal }} 个丢失素材移入回收站
                </UButton>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="migrating"
                  @click="onMigrateConfirm"
                >
                  迁移引用文件入库…
                </UButton>
              </div>
              <p v-if="storageMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                {{ storageMsg }}
              </p>
            </section>

            <!-- K-09：整库迁移向导（U 盘 / 移动硬盘） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">迁移到 U 盘 / 移动硬盘</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                把当前库的数据库、素材、缩略图、标注与裁切参数完整复制到移动磁盘，并注册成新库。
                数据库用一致性快照导出并做 integrity_check；迁移完成后需手动确认再重启切换，
                原库不会被删除。
              </p>
              <div class="mt-3 flex flex-wrap items-center gap-2">
                <input
                  :value="migrationTarget"
                  readonly
                  placeholder="尚未选择目标文件夹"
                  class="h-8 min-w-56 flex-1 rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary placeholder:text-fg-muted focus:border-brand-500 focus:outline-none"
                />
                <UButton size="sm" variant="secondary" :disabled="migrationBusy" @click="pickMigrationTarget">
                  选择文件夹…
                </UButton>
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <input
                  v-model="migrationName"
                  placeholder="新库名称"
                  class="h-8 w-52 rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <UButton size="sm" :loading="migrationBusy" @click="runMigration">
                  开始迁移
                </UButton>
                <UButton
                  v-if="migratedLibraryId"
                  size="sm"
                  variant="secondary"
                  @click="switchToMigrated"
                >
                  切换并重启
                </UButton>
              </div>
              <div v-if="migrationProgress" class="mt-3">
                <div class="flex justify-between text-[11px] text-fg-tertiary">
                  <span>
                    {{
                      migrationProgress.phase === 'scan'
                        ? '扫描库目录…'
                        : migrationProgress.phase === 'copy'
                          ? `复制 ${migrationProgress.current} / ${migrationProgress.total}`
                          : migrationProgress.phase === 'verify'
                            ? '校验数据库…'
                            : '完成'
                    }}
                  </span>
                  <span>{{ migrationPercent() }}%</span>
                </div>
                <div class="mt-1 h-1.5 w-full overflow-hidden rounded bg-surface-3">
                  <div
                    class="h-full bg-brand-500 transition-all"
                    :style="{ width: `${migrationPercent()}%` }"
                  />
                </div>
              </div>
              <p v-if="migrationMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                {{ migrationMsg }}
              </p>
            </section>

            <!-- B-13：回收站保留期 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">回收站保留期</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                超过保留期的回收站素材会在下次启动/修改设置时自动清理（库内副本字节一起删）。
                默认永久保留；清理前可随时恢复。
              </p>
              <select
                :value="trashRetentionDays"
                class="mt-3 h-8 w-full max-w-48 rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                @change="setTrashRetention(Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="opt in TRASH_RETENTION_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </section>

            <!-- F16：库定时备份 -->
            <section
              id="settings-backup"
              class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
            >
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">自动备份</h3>
                <USwitch
                  size="sm"
                  :model-value="backupCfg?.enabled ?? false"
                  aria-label="自动备份"
                  @update:model-value="setBackupEnabled"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                定期把数据库备份到资源库 backups/
                目录（素材引用模式下的原文件不在备份范围内）。备份在后台静默进行，不阻塞素材操作。
                有系统密钥环时自动 AES-256-GCM 加密（仅当前系统用户可恢复）；同时写 SHA256
                manifest，导入前会校验。
              </p>
              <template v-if="backupCfg?.enabled">
                <div class="mt-3 flex items-center gap-2">
                  <span class="text-xs text-fg-muted">备份频率</span>
                  <button
                    v-for="d in [1, 7, 30]"
                    :key="d"
                    type="button"
                    class="rounded-md border px-2.5 py-1 text-xs transition-colors"
                    :class="
                      backupCfg.intervalDays === d
                        ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                        : 'border-line-subtle bg-surface-1 text-fg-secondary hover:border-brand-400'
                    "
                    @click="setBackupInterval(d)"
                  >
                    {{ d === 1 ? '每天' : d === 7 ? '每周' : '每月' }}
                  </button>
                  <span class="ml-2 text-xs text-fg-muted">保留</span>
                  <input
                    v-model.number="backupKeep"
                    type="number"
                    min="1"
                    max="100"
                    class="h-7 w-16 px-2 text-xs rounded-md border border-line-default bg-surface-1 text-fg-primary"
                    @change="setBackupKeep"
                  />
                  <span class="text-xs text-fg-muted">份</span>
                </div>
                <p v-if="backupCfg.lastAt" class="mt-2 text-[11px] text-fg-tertiary">
                  上次备份：{{ new Date(backupCfg.lastAt).toLocaleString() }}
                </p>
              </template>
              <div class="mt-3 flex items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="backupRunning"
                  @click="onBackupNow"
                >
                  立即备份
                </UButton>
                <UButton size="sm" variant="ghost" @click="onOpenBackupDir">打开备份目录</UButton>
              </div>
              <div class="mt-3 border-t border-line-subtle pt-3">
                <p class="text-[11px] leading-5 text-fg-tertiary">
                  整库迁移：导出单个 .db（明文，换机用）；导入支持 .db / 加密 .leafbak，导入前校验
                  SHA256 并二次确认。恢复出厂会清空数据库后重启。
                </p>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                  <UButton
                    size="sm"
                    variant="secondary"
                    :loading="dbBusy === 'export'"
                    @click="onExportDb"
                  >
                    导出数据库
                  </UButton>
                  <UButton
                    size="sm"
                    variant="secondary"
                    :loading="dbBusy === 'import'"
                    @click="onImportDb"
                  >
                    导入数据库
                  </UButton>
                  <UButton
                    size="sm"
                    variant="ghost"
                    class="text-danger"
                    :loading="dbBusy === 'reset'"
                    @click="onFactoryReset"
                  >
                    恢复出厂…
                  </UButton>
                </div>
                <p v-if="dbMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                  {{ dbMsg }}
                </p>
              </div>
              <div class="mt-3 border-t border-line-subtle pt-3">
                <p class="text-[11px] leading-5 text-fg-tertiary">
                  库快照：连同原文件、缩略图与附属目录一起备份，换机/误删可完整恢复。
                  <span v-if="snapshotEstimate">
                    当前约 {{ (snapshotEstimate.bytes / 1024 / 1024).toFixed(1) }} MB /
                    {{ snapshotEstimate.files }} 个文件。
                  </span>
                  恢复前校验 SHA256，现有数据改名 `.pre-restore-*` 保留。
                </p>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                  <UButton
                    size="sm"
                    variant="secondary"
                    :loading="dbBusy === 'snapshot'"
                    @click="onCreateSnapshot"
                  >
                    创建库快照…
                  </UButton>
                  <UButton
                    size="sm"
                    variant="secondary"
                    :loading="dbBusy === 'restore'"
                    @click="onRestoreSnapshot"
                  >
                    从快照恢复…
                  </UButton>
                </div>
              </div>
              <p v-if="backupMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                {{ backupMsg }}
              </p>
            </section>

            <!-- M-04：元数据清单（CSV/JSON 导出 + 回填） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">元数据清单</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                导出全库清单（id、路径、评分、收藏、描述、标签等）供 Excel/脚本审计或迁移； 导入时按
                id → 绝对路径 → 唯一文件名匹配已有素材，只回填评分/收藏/描述/标签，
                不新建素材、不搬文件夹。CSV 支持中文表头，字段按列名识别。
              </p>
              <div class="mt-3 flex flex-wrap items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="metadataBusy === 'csv'"
                  @click="onExportMetadata('csv')"
                >
                  导出 CSV
                </UButton>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="metadataBusy === 'json'"
                  @click="onExportMetadata('json')"
                >
                  导出 JSON
                </UButton>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="metadataBusy === 'import'"
                  @click="onImportMetadata"
                >
                  导入并回填…
                </UButton>
              </div>
              <p v-if="metadataMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                {{ metadataMsg }}
              </p>
            </section>

            <!-- M-01 / M-02：Eagle 互操作 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">Eagle 迁移</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                直接读取 Eagle 的 <code>.library</code> 文件夹或
                <code>.eaglepack</code> 包：保留文件夹层级、标签、评分、来源 URL、描述与 标注（Eagle
                只存纯文本，Leaf 额外保留区域框/时间点）；同名路径默认跳过，
                也可只回填元数据。导出为 store-only zip，可在 Eagle 与其他 Leaf 库之间往返。
              </p>
              <div class="mt-3 flex flex-wrap items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="eagleBusy === 'import'"
                  @click="onImportEagle(false)"
                >
                  导入 Eagle 库…
                </UButton>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="eagleBusy === 'pack'"
                  @click="onImportEagle(true)"
                >
                  导入 eaglepack…
                </UButton>
                <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
                  <input v-model="eagleConflict" type="radio" value="skip" />
                  重复跳过
                </label>
                <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
                  <input v-model="eagleConflict" type="radio" value="update" />
                  重复项回填元数据
                </label>
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="eagleBusy === 'export'"
                  @click="onExportEagle"
                >
                  导出 eaglepack…
                </UButton>
                <label class="flex items-center gap-1.5 text-[11px] text-fg-secondary">
                  <input v-model="eagleIncludeOriginals" type="checkbox" />
                  打包原图（关闭则只出清单，体积小、不可直接回导）
                </label>
              </div>
              <p v-if="eagleMsg" class="mt-2 whitespace-pre-wrap text-[11px] text-fg-secondary">
                {{ eagleMsg }}
              </p>
            </section>
          </template>

          <!-- ════════ 左栏 ════════ -->
          <template v-else-if="activeTab === 'sidebar'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">在侧栏显示的文件：</h3>
              <div class="grid grid-cols-3 gap-x-6 gap-y-2.5">
                <!-- 全部固定显示（Eagle 同款灰置项） -->
                <span
                  class="flex cursor-not-allowed items-center gap-2 text-xs text-fg-muted"
                  title="「全部」固定显示，不可隐藏"
                >
                  <span
                    class="flex size-3.5 items-center justify-center rounded-[3px] border border-line-strong bg-surface-hover opacity-50"
                  >
                    <AppIcon icon="ic-check" :size="9" class="text-fg-secondary" />
                  </span>
                  全部
                </span>
                <button
                  v-for="row in sidebarRows"
                  :key="row.key"
                  type="button"
                  role="checkbox"
                  :aria-checked="isSidebarVisible(row.key)"
                  class="flex items-center gap-2 text-left text-xs text-fg-primary"
                  @click="setSidebarVisible(row.key, !isSidebarVisible(row.key))"
                >
                  <span
                    class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
                    :class="
                      isSidebarVisible(row.key)
                        ? 'border-brand-500 bg-brand-500'
                        : 'border-line-strong'
                    "
                  >
                    <AppIcon
                      v-if="isSidebarVisible(row.key)"
                      icon="ic-check"
                      :size="9"
                      class="text-white"
                    />
                  </span>
                  {{ row.label }}
                </button>
              </div>
              <div class="my-3 border-t border-line-subtle" />
              <div class="grid grid-cols-3 gap-x-6 gap-y-2.5">
                <button
                  v-for="row in sidebarRows2"
                  :key="row.key"
                  type="button"
                  role="checkbox"
                  :aria-checked="isSidebarVisible(row.key)"
                  class="flex items-center gap-2 text-left text-xs text-fg-primary"
                  @click="setSidebarVisible(row.key, !isSidebarVisible(row.key))"
                >
                  <span
                    class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
                    :class="
                      isSidebarVisible(row.key)
                        ? 'border-brand-500 bg-brand-500'
                        : 'border-line-strong'
                    "
                  >
                    <AppIcon
                      v-if="isSidebarVisible(row.key)"
                      icon="ic-check"
                      :size="9"
                      class="text-white"
                    />
                  </span>
                  {{ row.label }}
                </button>
              </div>
            </section>
          </template>

          <!-- ════════ 操控 ════════ -->
          <template v-else-if="activeTab === 'control'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">鼠标</h3>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">双击文件</span>
                <div class="flex items-center gap-10">
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="dblClickAction === 'preview'"
                    class="flex items-center gap-1.5 text-xs text-fg-primary"
                    @click="setDblClickAction('preview')"
                  >
                    <span
                      class="flex size-3.5 items-center justify-center rounded-full border"
                      :class="
                        dblClickAction === 'preview' ? 'border-brand-500' : 'border-line-strong'
                      "
                    >
                      <span
                        class="size-1.5 rounded-full"
                        :class="dblClickAction === 'preview' ? 'bg-brand-500' : ''"
                      />
                    </span>
                    预览
                  </button>
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="dblClickAction === 'system'"
                    class="flex items-center gap-1.5 text-xs text-fg-primary"
                    title="用系统默认应用打开文件"
                    @click="setDblClickAction('system')"
                  >
                    <span
                      class="flex size-3.5 items-center justify-center rounded-full border"
                      :class="
                        dblClickAction === 'system' ? 'border-brand-500' : 'border-line-strong'
                      "
                    >
                      <span
                        class="size-1.5 rounded-full"
                        :class="dblClickAction === 'system' ? 'bg-brand-500' : ''"
                      />
                    </span>
                    在默认应用打开
                  </button>
                </div>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">键盘</h3>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">空格键</span>
                <div class="flex items-center gap-10">
                  <span class="flex items-center gap-1.5 text-xs text-fg-primary">
                    <span
                      class="flex size-3.5 items-center justify-center rounded-full border border-brand-500"
                    >
                      <span class="size-1.5 rounded-full bg-brand-500" />
                    </span>
                    快速预览
                  </span>
                  <span
                    class="flex cursor-not-allowed items-center gap-1.5 text-xs text-fg-muted"
                    title="Leaf 暂不支持 Quick Look"
                  >
                    <span class="size-3.5 rounded-full border border-line-strong" />
                    Quick Look
                  </span>
                  <span
                    class="flex cursor-not-allowed items-center gap-1.5 text-xs text-fg-muted"
                    title="空格键固定为快速预览"
                  >
                    <span class="size-3.5 rounded-full border border-line-strong" />
                    滚动页面
                  </span>
                </div>
              </div>
            </section>
          </template>

          <!-- ════════ 快捷键 ════════ -->
          <template v-else-if="activeTab === 'shortcuts'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-2 text-xs font-medium text-fg-primary">首启漏斗（本机）</h3>
              <p class="mb-2 text-[11px] text-fg-secondary">{{ funnelText }}</p>
              <div class="grid grid-cols-[64px_1fr] gap-y-1 text-[11px]">
                <span class="text-fg-muted">首次导入</span>
                <span class="text-fg-secondary">{{
                  funnelState?.import ? new Date(funnelState.import).toLocaleString() : '未完成'
                }}</span>
                <span class="text-fg-muted">首次搜索</span>
                <span class="text-fg-secondary">{{
                  funnelState?.search ? new Date(funnelState.search).toLocaleString() : '未完成'
                }}</span>
                <span class="text-fg-muted">首次 AI</span>
                <span class="text-fg-secondary">{{
                  funnelState?.ai ? new Date(funnelState.ai).toLocaleString() : '未完成'
                }}</span>
              </div>
              <p class="mt-2 text-[10px] text-fg-muted">
                只记录三个时间点，不上传、不关联素材内容；用于验证新用户是否走完导入 → 搜索 → AI。
              </p>
            </section>
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="mb-2 flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">应用内快捷键（可改键）</h3>
                <span class="text-[10px] text-fg-muted">{{ appShortcutDefs.length }} 项</span>
              </div>
              <p class="mb-3 text-[11px] text-fg-tertiary">
                菜单动作与模块直达都可改；留空表示不绑定。保存后原生菜单立即重建，无需重启。格式如
                <code class="rounded bg-surface-0 px-1">CmdOrCtrl+Shift+O</code>。
              </p>
              <div class="max-h-80 space-y-1 overflow-y-auto pr-1">
                <div
                  v-for="d in appShortcutDefs"
                  :key="d.id"
                  class="flex items-center gap-2 rounded-md bg-surface-0 px-2 py-1"
                >
                  <span class="w-36 shrink-0 truncate text-[11px] text-fg-secondary">
                    {{ d.label }}
                  </span>
                  <input
                    v-model="appShortcutValues[d.id]"
                    type="text"
                    class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                    :placeholder="d.defaultAccelerator || '未绑定'"
                  />
                  <button
                    class="shrink-0 text-[10px] text-fg-muted hover:text-fg-primary"
                    title="恢复该项默认值"
                    @click="appShortcutValues[d.id] = d.defaultAccelerator"
                  >
                    默认
                  </button>
                </div>
              </div>
              <p v-if="appShortcutError" class="mt-2 text-[10px] text-danger-600">
                {{ appShortcutError }}
              </p>
              <p v-if="appShortcutConflicts.length" class="mt-1 text-[10px] text-danger-600">
                冲突：{{
                  appShortcutConflicts
                    .map((c) =>
                      c.ids.map((id) => appShortcutDefs.find((d) => d.id === id)?.label).join(' / ')
                    )
                    .join('；')
                }}
              </p>
              <div class="mt-3 flex flex-wrap gap-2">
                <UButton size="sm" :loading="appShortcutBusy" @click="onSaveAppShortcuts">
                  保存并生效
                </UButton>
                <UButton size="sm" variant="ghost" @click="onResetAppShortcuts">恢复默认</UButton>
                <UButton size="sm" variant="ghost" @click="onExportAppShortcuts">导出</UButton>
                <UButton size="sm" variant="ghost" @click="onImportAppShortcuts">导入</UButton>
              </div>
            </section>
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-2 text-xs font-medium text-fg-primary">全局快捷键</h3>
              <p class="mb-3 text-[11px] text-fg-tertiary">
                默认关闭。开启后在任意应用可用；组合键被其他应用占用时会在下方提示。
              </p>
              <div class="space-y-2">
                <div
                  v-for="item in [
                    { key: 'search' as const, label: '搜索素材' },
                    { key: 'importFiles' as const, label: '快速导入文件' }
                  ]"
                  :key="item.key"
                  class="flex items-center gap-3 rounded-md bg-surface-0 px-3 py-2"
                >
                  <USwitch v-model="globalShortcuts[item.key].enabled" />
                  <span class="w-24 text-xs text-fg-primary">{{ item.label }}</span>
                  <input
                    v-model="globalShortcuts[item.key].accelerator"
                    type="text"
                    class="h-7 flex-1 rounded-md border border-line-default bg-surface-1 px-2 font-mono text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                    placeholder="CommandOrControl+Shift+K"
                  />
                </div>
              </div>
              <p v-if="globalShortcutErrors.search" class="mt-2 text-[10px] text-danger-600">
                搜索：{{ globalShortcutErrors.search }}
              </p>
              <p v-if="globalShortcutErrors.importFiles" class="mt-1 text-[10px] text-danger-600">
                导入：{{ globalShortcutErrors.importFiles }}
              </p>
              <div class="mt-3">
                <UButton size="sm" :loading="globalShortcutBusy" @click="onSaveGlobalShortcuts">
                  保存并生效
                </UButton>
              </div>
            </section>
            <div class="relative mb-4">
              <AppIcon
                icon="ic_search"
                :size="12"
                class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
              />
              <input
                v-model="shortcutQuery"
                type="text"
                placeholder="搜索…"
                class="h-8 w-full rounded-md border border-line-subtle bg-surface-0 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none"
              />
            </div>
            <section
              v-for="g in filteredShortcutGroups"
              :key="g.name"
              class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4"
            >
              <h3 class="mb-2 text-xs font-medium text-fg-primary">
                {{ g.name }}
                <span class="text-fg-muted">({{ g.rows.length }})</span>
              </h3>
              <div class="flex flex-col gap-0.5">
                <div
                  v-for="r in g.rows"
                  :key="r.label"
                  class="flex items-center justify-between rounded-md bg-surface-0 px-3 py-1.5"
                >
                  <span class="text-xs text-fg-primary">{{ r.label }}</span>
                  <span class="font-mono text-[11px] text-fg-tertiary">{{ r.keys }}</span>
                </div>
              </div>
            </section>
          </template>

          <!-- ════════ 截图 ════════ -->
          <template v-else-if="activeTab === 'screenshot'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">截图选项</h3>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">截图快捷键</span>
                <div class="flex items-center gap-2">
                  <USwitch
                    :model-value="screenshotSettings?.shortcutEnabled ?? true"
                    @update:model-value="(v: boolean) => patchScreenshot({ shortcutEnabled: v })"
                  />
                  <span class="text-[11px] text-fg-tertiary">⌘⇧A 全局唤起截图</span>
                </div>
              </div>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">输出格式</span>
                <select
                  class="h-7 w-36 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary"
                  :value="screenshotSettings?.format ?? 'png'"
                  @change="
                    patchScreenshot({
                      format: ($event.target as HTMLSelectElement).value as 'png' | 'jpg'
                    })
                  "
                >
                  <option value="png">PNG（无损）</option>
                  <option value="jpg">JPG（体积小）</option>
                </select>
              </div>
              <div
                v-if="screenshotSettings?.format === 'jpg'"
                class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5"
              >
                <span class="text-xs text-fg-secondary">质量</span>
                <input
                  type="range"
                  min="1"
                  max="100"
                  :value="screenshotSettings?.quality ?? 90"
                  class="w-40"
                  @change="
                    patchScreenshot({ quality: Number(($event.target as HTMLInputElement).value) })
                  "
                />
              </div>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">保存路径</span>
                <div class="flex min-w-0 items-center gap-2">
                  <span class="min-w-0 flex-1 truncate text-xs text-fg-primary">
                    {{ screenshotSettings?.saveDir || '当前资源库/screenshots' }}
                  </span>
                  <UButton size="sm" variant="secondary" @click="onPickScreenshotDir"
                    >选择…</UButton
                  >
                </div>
              </div>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">自动标签</span>
                <div class="flex items-center gap-2">
                  <USwitch
                    :model-value="screenshotSettings?.autoTag ?? true"
                    @update:model-value="(v: boolean) => patchScreenshot({ autoTag: v })"
                  />
                  <span class="text-[11px] text-fg-tertiary">入库时自动添加「截图」标签</span>
                </div>
              </div>
            </section>
          </template>

          <!-- ════════ 通知 ════════ -->
          <template v-else-if="activeTab === 'notification'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">弹出通知</h3>
                <USwitch
                  size="sm"
                  :model-value="notifyMaster"
                  aria-label="启用弹出通知"
                  @update:model-value="setNotifyMaster"
                />
              </div>
              <div
                class="mt-3 flex flex-col gap-2.5"
                :class="notifyMaster ? '' : 'opacity-40'"
                :inert="!notifyMaster"
              >
                <button
                  type="button"
                  role="checkbox"
                  :aria-checked="notifyProcessing"
                  class="flex items-center gap-2 text-left text-xs text-fg-primary"
                  @click="setNotify('processing', !notifyProcessing)"
                >
                  <span
                    class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
                    :class="
                      notifyProcessing ? 'border-brand-500 bg-brand-500' : 'border-line-strong'
                    "
                  >
                    <AppIcon v-if="notifyProcessing" icon="ic-check" :size="9" class="text-white" />
                  </span>
                  素材处理完成时，弹出通知
                </button>
                <button
                  type="button"
                  role="checkbox"
                  :aria-checked="notifyUpdate"
                  class="flex items-center gap-2 text-left text-xs text-fg-primary"
                  @click="setNotify('update', !notifyUpdate)"
                >
                  <span
                    class="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border"
                    :class="notifyUpdate ? 'border-brand-500 bg-brand-500' : 'border-line-strong'"
                  >
                    <AppIcon v-if="notifyUpdate" icon="ic-check" :size="9" class="text-white" />
                  </span>
                  应用更新可用时，弹出通知
                </button>
              </div>
            </section>
          </template>

          <!-- ════════ 密码保护 ════════ -->
          <template v-else-if="activeTab === 'privacy'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">启用密码锁</h3>
                <USwitch
                  size="sm"
                  :model-value="actions.lockEnabled.value"
                  aria-label="启用密码锁"
                  title="前往素材库设置密码锁"
                  @update:model-value="goPrivacySettings"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                密码锁可保护您的内容在您不在时不被窥视。在密码锁设置完成后，可以通过菜单
                「Leaf」→「锁定」进行上锁。
                {{ actions.lockEnabled.value ? '当前已启用——进入素材库需解锁。' : '当前未启用。' }}
              </p>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between gap-3">
                <h3 class="text-xs font-medium text-fg-primary">数据库加密状态</h3>
                <span
                  class="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-600"
                  >当前：未加密</span
                >
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                素材库数据库、缩略图缓存与原文件都是明文，依赖系统账户与磁盘权限保护；
                「密码锁」只拦截界面和本地接口读取，<strong class="text-fg-secondary"
                  >不等于磁盘加密</strong
                >。
              </p>
              <p class="mt-1 text-[11px] leading-5 text-fg-tertiary">
                建议开启系统全盘加密（BitLocker / FileVault），敏感库放在加密卷；备份已支持
                AES-256-GCM 与 SHA256 校验。SQLCipher/加密容器的取舍见
                <code class="rounded bg-surface-1 px-1 py-0.5 text-[10px]"
                  >docs/数据库加密评估-2026-12.md</code
                >。
              </p>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">搜索别名与纠错</h3>
                <USwitch
                  size="sm"
                  :model-value="searchAliasOn"
                  aria-label="启用搜索别名与纠错"
                  @update:model-value="toggleSearchAlias"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                开启后支持拼音全拼/首字母（lo → logo、chengshi → 城市）、常见繁简互转、
                海报/标志等中英同义词，以及零结果时的一次拼写纠错。关闭后只按原词匹配。
              </p>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">本地搜索质量记录</h3>
                <USwitch
                  size="sm"
                  :model-value="searchAnalyticsOn"
                  aria-label="记录本地搜索质量"
                  @update:model-value="toggleSearchAnalytics"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                只在本机记录查询词、结果数、是否点开，以及零结果后有没有改写；不记素材内容、
                文件路径或账号信息，最多 500 条。用于以后改搜索排序，关闭后立即停止写入。
              </p>
              <div class="mt-3 grid grid-cols-5 gap-2 text-center">
                <div class="rounded-md bg-surface-1 px-2 py-2">
                  <p class="text-sm font-medium tabular-nums text-fg-primary">
                    {{ searchAnalyticsStats.total }}
                  </p>
                  <p class="text-[10px] text-fg-tertiary">查询</p>
                </div>
                <div class="rounded-md bg-surface-1 px-2 py-2">
                  <p class="text-sm font-medium tabular-nums text-fg-primary">
                    {{ searchAnalyticsStats.zero }}
                  </p>
                  <p class="text-[10px] text-fg-tertiary">零结果</p>
                </div>
                <div class="rounded-md bg-surface-1 px-2 py-2">
                  <p class="text-sm font-medium tabular-nums text-fg-primary">
                    {{ searchAnalyticsStats.clicked }}
                  </p>
                  <p class="text-[10px] text-fg-tertiary">点开</p>
                </div>
                <div class="rounded-md bg-surface-1 px-2 py-2">
                  <p class="text-sm font-medium tabular-nums text-fg-primary">
                    {{ searchAnalyticsStats.rewrites }}
                  </p>
                  <p class="text-[10px] text-fg-tertiary">零结果后改写</p>
                </div>
                <div class="rounded-md bg-surface-1 px-2 py-2">
                  <p class="text-sm font-medium tabular-nums text-fg-primary">
                    {{ Math.round(searchAnalyticsStats.recoveryRate * 100) }}%
                  </p>
                  <p class="text-[10px] text-fg-tertiary">改写后命中</p>
                </div>
              </div>
              <button
                type="button"
                class="mt-3 text-[11px] text-fg-tertiary underline-offset-2 hover:text-fg-primary hover:underline"
                @click="resetSearchAnalytics"
              >
                清空本地记录
              </button>
            </section>
          </template>

          <!-- ════════ 自动导入 ════════ -->
          <template v-else-if="activeTab === 'autoimport'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">启用自动导入</h3>
                <USwitch
                  size="sm"
                  :model-value="watchedEnabled"
                  aria-label="启用自动导入"
                  @update:model-value="toggleWatchedEnabled"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                “自动导入”功能可监控指定的文件夹，发现新文件后自动导入素材库。设置之后，只需将文件放入被监控的文件夹，Leaf
                便会自动将这些文件导入到素材库中。
              </p>
              <p class="mt-1 text-[11px] leading-5 text-fg-tertiary">
                C-06
                语义说明：这是“只增不改”的导入模式——库里已有素材不会被删除、重命名或跟随源文件夹变化；
                需要反向同步请手动处理。
              </p>

              <div class="mt-4 rounded-md border border-line-subtle bg-surface-1 p-3">
                <label class="mb-1.5 block text-xs font-medium text-fg-primary" for="import-policy">
                  C-14 重复导入策略
                </label>
                <select
                  id="import-policy"
                  :value="importPolicy"
                  class="h-8 w-full rounded-md border border-line-default bg-surface-1 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  @change="
                    setImportPolicy(
                      ($event.target as HTMLSelectElement).value as ImportDuplicatePolicy
                    )
                  "
                >
                  <option v-for="opt in IMPORT_POLICY_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
                <p class="mt-1.5 text-[11px] leading-5 text-fg-tertiary">
                  {{ IMPORT_POLICY_OPTIONS.find((o) => o.value === importPolicy)?.description }}
                </p>
              </div>

              <template v-if="watchedEnabled">
                <button
                  type="button"
                  class="mt-4 flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left text-xs text-fg-primary transition-colors duration-fast hover:bg-surface-hover"
                  @click="addWatchedFolder"
                >
                  <AppIcon
                    icon="preferences/ic-watch-folder"
                    :size="15"
                    class="shrink-0 text-fg-secondary"
                  />
                  <span class="flex-1">添加监视的文件夹...</span>
                  <AppIcon icon="preferences/ic-next" :size="12" class="text-fg-muted" />
                </button>
                <div
                  v-for="folder in watchedFolders"
                  :key="folder"
                  class="flex items-center gap-2 rounded-md px-1 py-1.5 text-xs hover:bg-surface-hover"
                >
                  <AppIcon
                    icon="preferences/ic-folder"
                    :size="15"
                    class="shrink-0 text-fg-secondary"
                  />
                  <span class="min-w-0 flex-1 truncate text-fg-primary" :title="folder">
                    {{ folder }}
                  </span>
                  <button
                    type="button"
                    class="shrink-0 text-xs text-fg-brand hover:underline"
                    @click="removeWatchedFolder(folder)"
                  >
                    停止监控
                  </button>
                </div>
                <p
                  v-if="watchedFolders.length === 0"
                  class="mt-1 px-1 text-[11px] text-fg-tertiary"
                >
                  还没有监控文件夹，点击上方「添加监视的文件夹...」开始。
                </p>
              </template>
            </section>

            <!-- F8：剪贴板常驻监听（Eagle「监听剪贴板」） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">监听剪贴板</h3>
                <USwitch
                  size="sm"
                  :model-value="clipboardWatchEnabled"
                  aria-label="监听剪贴板"
                  @update:model-value="toggleClipboardWatch"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                开启后，复制到剪贴板的文件路径或图片会自动导入素材库（系统通知提醒）。应用内复制素材操作不会被重复导入。
              </p>
              <div
                v-if="clipboardWatchEnabled"
                class="mt-3 flex items-center justify-between border-t border-line-subtle pt-3"
              >
                <div>
                  <p class="text-xs text-fg-primary">暂停导入</p>
                  <p class="mt-0.5 text-[11px] text-fg-tertiary">
                    暂停期间复制的内容不会补导入；托盘菜单也可切换。
                  </p>
                </div>
                <USwitch
                  size="sm"
                  :model-value="clipboardWatchPaused"
                  aria-label="暂停剪贴板导入"
                  @update:model-value="toggleClipboardPaused"
                />
              </div>
              <div v-if="clipboardWatchEnabled" class="mt-3 border-t border-line-subtle pt-3">
                <p class="text-xs text-fg-primary">排除应用</p>
                <p class="mt-0.5 text-[11px] text-fg-tertiary">
                  前台是这些应用时不自动导入（如密码管理器、聊天工具）。填进程名，每行一个，例如
                  <code class="rounded bg-surface-0 px-1">KeePassXC</code>；Windows 可不带
                  <code class="rounded bg-surface-0 px-1">.exe</code>。
                </p>
                <textarea
                  v-model="clipboardExcludedApps"
                  rows="3"
                  class="mt-2 w-full rounded-md border border-line-default bg-surface-1 px-2 py-1.5 font-mono text-[11px] text-fg-primary focus:border-brand-500 focus:outline-none"
                  placeholder="KeePassXC&#10;1Password&#10;WeChat"
                />
                <div class="mt-2">
                  <UButton
                    size="sm"
                    :loading="clipboardExcludedBusy"
                    @click="saveClipboardExcludedApps"
                  >
                    保存排除清单
                  </UButton>
                </div>
              </div>
            </section>
          </template>

          <!-- ════════ AI 搜索 ════════ -->
          <template v-else-if="activeTab === 'ai'">
            <!-- E-01/E-03：一页看清三条任务链各自走哪个模型 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">任务路由</h3>
              <div class="mt-2 grid gap-1.5 text-[11px] text-fg-tertiary sm:grid-cols-3">
                <div class="rounded-md bg-surface-0 px-2 py-1.5">
                  <span class="text-fg-secondary">文本</span>
                  <span class="ml-1">
                    {{ aiCfg?.text.label ?? 'DeepSeek' }} ·
                    {{ aiCfg?.text.model ?? 'deepseek-chat' }}
                  </span>
                </div>
                <div class="rounded-md bg-surface-0 px-2 py-1.5">
                  <span class="text-fg-secondary">视觉</span>
                  <span class="ml-1">
                    {{ aiCfg?.vision.enabled ? aiCfg.vision.model || '未填模型' : '未启用' }}
                  </span>
                </div>
                <div class="rounded-md bg-surface-0 px-2 py-1.5">
                  <span class="text-fg-secondary">嵌入</span>
                  <span class="ml-1">本地 CLIP · 512 维</span>
                </div>
              </div>
              <p class="mt-2 text-[10px] leading-4 text-fg-muted">
                三条链各自独立：切换文本模型不会影响视觉打标与向量索引；视觉端点留空时走 DeepSeek
                主端点。
              </p>
            </section>
            <!-- F12：文字识别（OCR） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">文字识别（OCR）</h3>
                <USwitch
                  size="sm"
                  :model-value="ocrStatus?.enabled ?? false"
                  aria-label="文字识别"
                  @update:model-value="toggleOcr"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                开启后自动识别图片中的文字（首次使用需下载语言包），识别完成后可直接按图片内文字搜索，检查器中可查看与复制。语言包越多、首次下载越久。
              </p>
              <div v-if="ocrStatus?.enabled" class="mt-3">
                <div class="mb-1 text-[10px] text-fg-muted">识别语言</div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="lang in OCR_LANGUAGE_OPTIONS"
                    :key="lang.id"
                    type="button"
                    class="rounded-full border px-2 py-0.5 text-[10px] transition"
                    :class="
                      ocrStatus.languages.includes(lang.id)
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-line-subtle text-fg-secondary hover:border-line'
                    "
                    :aria-pressed="ocrStatus.languages.includes(lang.id)"
                    @click="toggleOcrLanguage(lang.id)"
                  >
                    {{ lang.label }}
                  </button>
                </div>
                <label class="mt-2 flex items-center gap-2 text-[10px] text-fg-muted">
                  低置信提示阈值
                  <select
                    class="rounded border border-line-subtle bg-surface-1 px-1.5 py-0.5 text-[10px] text-fg-secondary"
                    :value="ocrStatus.minConfidence"
                    @change="changeOcrMinConfidence"
                  >
                    <option :value="0">不提示</option>
                    <option :value="40">40%</option>
                    <option :value="60">60%</option>
                    <option :value="80">80%</option>
                  </select>
                  <span>低于阈值时检查器标“建议核对”</span>
                </label>
              </div>
              <div
                v-if="ocrStatus?.enabled"
                class="mt-3 flex items-center gap-2 text-[11px] text-fg-secondary"
              >
                <span>待识别 {{ ocrStatus.pendingTotal }} 张</span>
                <UButton size="sm" variant="secondary" :loading="ocrBusy" @click="runOcrAll">
                  识别全部缺失
                </UButton>
              </div>
            </section>
            <!-- 文档正文抽取：与 OCR 同一套队列语义（后台低优先级、缺失可批量补） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">文档正文抽取</h3>
                <USwitch
                  size="sm"
                  :model-value="docTextStatus?.enabled ?? false"
                  aria-label="文档正文抽取"
                  @update:model-value="toggleDocText"
                />
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                开启后自动抽取 docx / xlsx / pptx / odf / rtf / epub / pdf 以及 txt / md / csv
                等文本类素材的正文，抽取后可直接按文档内容搜索（旧版 .doc / .xls / .ppt
                不支持，需要外部转换器）。
              </p>
              <div
                v-if="docTextStatus?.enabled"
                class="mt-3 flex items-center gap-2 text-[11px] text-fg-secondary"
              >
                <span>待抽取 {{ docTextStatus.pendingTotal }} 个</span>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="docTextBusy"
                  @click="runDocTextAll"
                >
                  抽取全部缺失
                </UButton>
              </div>
            </section>

            <!-- G1：图文向量档（中文文搜图 + 找相似第二档） -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">
                  图文向量检索（中文文搜图 + 视觉相似）
                </h3>
                <UBadge v-if="vecStatus?.ready" variant="success">
                  模型就绪 · 已索引 {{ vecStatus.indexed }}
                </UBadge>
                <UBadge v-else-if="vecStatus?.installed" variant="warning">模型未通过自检</UBadge>
                <UBadge v-else variant="neutral">未下载模型</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                在素材本机跑一个中文图文模型（Chinese-CLIP ViT-B/16，约
                {{ vecMb(vecStatus?.approxBytes ?? 0) }}
                MB，首次需要联网下载；推理全程本地，不上传任何图片）。建好索引后多出两档：
              </p>
              <ul class="mt-1 space-y-0.5 text-[11px] leading-5 text-fg-tertiary">
                <li>
                  · 搜索框开
                  <span class="text-fg-secondary">AI 语义</span>
                  就能用中文按画面内容搜图（「红色日落的海边」），可与文件夹/标签/维度筛选组合
                </li>
                <li>
                  · 「找相似」在 pHash 之外多一档：pHash 只认近乎同一张的图，
                  这一档认改过一版、换过封面、构图相似的那类
                </li>
              </ul>
              <p class="mt-1 text-[11px] leading-5 text-fg-tertiary">
                实测口径（48 张真图池）：中文查询 top-1 命中 18/18；「池子里确实没有」的查询最高分
                低于阈值 {{ (vecStatus?.minScore?.text ?? 0.4).toFixed(2) }}
                时宁可返回空结果，也不给一张不相干的图充数。
              </p>

              <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-fg-secondary">
                <template v-if="!vecStatus">
                  <span>读不到向量服务状态（主进程未就绪？）</span>
                </template>
                <template v-else>
                  <button
                    v-if="!vecStatus.ready"
                    type="button"
                    class="rounded bg-brand-500 px-2 py-1 text-[11px] text-white disabled:opacity-50"
                    :disabled="vecBusy === 'download'"
                    @click="downloadVectorModel"
                  >
                    {{ vecBusy === 'download' ? '下载中…' : '下载模型' }}
                  </button>
                  <template v-else>
                    <UButton
                      size="sm"
                      variant="secondary"
                      :loading="vecBusy === 'index'"
                      :disabled="vecStatus.pending === 0"
                      @click="startIndex(false)"
                    >
                      补齐缺失（{{ vecStatus.pending }}）
                    </UButton>
                    <UButton size="sm" variant="ghost" @click="startIndex(true)">全量重建</UButton>
                    <UButton size="sm" variant="ghost" @click="clearVectors"> 清空向量 </UButton>
                    <UButton size="sm" variant="ghost" @click="removeVectorModel">
                      删除模型
                    </UButton>
                  </template>
                  <UButton
                    v-if="vecBusy === 'index'"
                    size="sm"
                    variant="ghost"
                    @click="cancelIndex"
                  >
                    取消
                  </UButton>
                  <span v-if="vecStatus.progress">
                    进度 {{ vecStatus.progress.done }}/{{ vecStatus.progress.total }}
                    <template v-if="vecStatus.progress.failed > 0">
                      · 失败 {{ vecStatus.progress.failed }}
                    </template>
                  </span>
                  <span v-else>模型文件 {{ vecMb(vecStatus.bytesOnDisk) }} MB</span>
                  <button
                    type="button"
                    class="text-[11px] text-fg-muted underline disabled:opacity-0"
                    :disabled="!vecStatus.lastError"
                    :title="vecStatus.lastError ?? ''"
                    @click="loadVectorStatus"
                  >
                    {{ vecStatus.lastError ? `上次失败：${vecStatus.lastError}` : '' }}
                  </button>
                </template>
              </div>
            </section>
          </template>

          <!-- ════════ AI 模型与任务（E-01：文本/视觉/嵌入同页） ════════ -->
          <template v-if="activeTab === 'ai'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">文本模型（Provider registry）</h3>
                <UBadge v-if="aiCfg?.text.keyConfigured" variant="success">
                  已配置 {{ aiCfg.text.keyHint }}
                </UBadge>
                <UBadge v-else variant="neutral">未配置</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                只处理文字：给「有正文或 OCR 文字」的素材生成摘要与标签建议，结果由你确认后写入。
                DeepSeek / OpenAI 走云端 Key，Ollama / LM Studio 走本机端点；Key
                经系统密钥环加密存本机，界面拿不到明文。每个 provider 单独保存端点、模型、单价与
                Key。
              </p>
              <div class="mt-3 flex flex-wrap gap-1.5">
                <button
                  v-for="p in aiCfg?.textProviders ?? []"
                  :key="p.provider"
                  type="button"
                  class="rounded-md border px-2 py-1 text-[11px] transition-colors"
                  :class="
                    textProvider === p.provider
                      ? 'border-brand-500 bg-brand-500/10 text-brand-600'
                      : 'border-line-default bg-surface-0 text-fg-secondary hover:border-brand-300'
                  "
                  @click="onSelectTextProvider(p.provider)"
                >
                  {{ p.label }}
                  <span v-if="p.keyConfigured && p.requiresKey" class="ml-0.5">✓</span>
                </button>
              </div>
              <div class="mt-3 grid gap-2 md:grid-cols-2">
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">端点（OpenAI 兼容）</span>
                  <input
                    v-model="textEndpointInput"
                    type="text"
                    autocomplete="off"
                    class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">模型名</span>
                  <input
                    v-model="textModelInput"
                    type="text"
                    autocomplete="off"
                    class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">输入价 ¥/百万 token</span>
                  <input
                    v-model.number="textPriceIn"
                    type="number"
                    min="0"
                    step="0.01"
                    class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">输出价 ¥/百万 token</span>
                  <input
                    v-model.number="textPriceOut"
                    type="number"
                    min="0"
                    step="0.01"
                    class="h-8 w-full rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
              </div>
              <div class="mt-2 flex items-center gap-2">
                <UButton size="sm" :loading="textProviderBusy" @click="onSaveTextProvider"
                  >保存 provider 配置</UButton
                >
                <span class="text-[10px] text-fg-tertiary">
                  {{
                    aiCfg?.text.requiresKey
                      ? '云端 Key 与端点可分别配置'
                      : '本地 provider 不需要 API Key'
                  }}
                </span>
              </div>
              <div v-if="aiCfg?.text.requiresKey" class="mt-3 flex items-center gap-2">
                <input
                  v-model="aiKeyInput"
                  type="password"
                  :placeholder="`${aiCfg?.text.label ?? 'Provider'} API Key`"
                  autocomplete="off"
                  class="h-8 min-w-0 flex-1 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <UButton
                  size="sm"
                  :loading="aiBusy"
                  :disabled="!aiKeyInput.trim()"
                  @click="onSaveAiKey"
                  >保存 Key</UButton
                >
                <UButton
                  v-if="aiCfg?.text.keyConfigured"
                  size="sm"
                  variant="ghost"
                  @click="onClearAiKey"
                  >清除</UButton
                >
              </div>
              <div class="mt-2 flex items-center gap-2">
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="aiBusy"
                  :disabled="!aiCfg?.configured"
                  @click="onTestAi"
                  >测试连接</UButton
                >
                <span v-if="aiTest" class="min-w-0 flex-1 truncate text-[11px] text-fg-tertiary">
                  {{ aiTest }}
                </span>
              </div>
            </section>

            <!-- E-12：AI 生成描述写入策略 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">AI 描述写入策略</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                控制「AI 摘要与标签」生成的描述如何落库；标签始终按同名复用追加，不受此设置影响。
              </p>
              <div class="mt-3 flex items-center gap-2">
                <select
                  v-model="descPolicy"
                  :disabled="descPolicyBusy"
                  class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  @change="onSaveDescPolicy"
                >
                  <option value="empty-only">仅空描述时填入（默认）</option>
                  <option value="overwrite">覆盖已有描述</option>
                  <option value="append">追加到已有描述后</option>
                  <option value="keep">保留描述，不写入</option>
                </select>
              </div>
            </section>

            <!-- E-11：AI 标签归一化/同义/黑名单 -->
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="text-xs font-medium text-fg-primary">AI 标签净化</h3>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                模型返回的标签会先做 NFC/空白归一化、大小写去重，再按下面的黑名单、同义词、
                置信度与每张上限筛选后写入；只影响新生成的标签，不改已有标签。
              </p>
              <div class="mt-3 grid gap-3 md:grid-cols-2">
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary"
                    >黑名单（每行/逗号分隔）</span
                  >
                  <textarea
                    v-model="tagBlacklistText"
                    rows="3"
                    placeholder="logo&#10;水印&#10;无关"
                    class="w-full rounded-md border border-line-default bg-surface-0 px-2 py-1.5 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">
                    同义词（一行一条「旧名=保留名」）
                  </span>
                  <textarea
                    v-model="tagSynonymsText"
                    rows="3"
                    placeholder="猫咪=猫&#10;cat=猫"
                    class="w-full rounded-md border border-line-default bg-surface-0 px-2 py-1.5 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
              </div>
              <div class="mt-3 flex flex-wrap items-end gap-4">
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">最低置信度（0–1）</span>
                  <input
                    v-model.number="tagMinConfidence"
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    class="h-8 w-28 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label class="block">
                  <span class="mb-1 block text-[11px] text-fg-secondary">每张最多标签数</span>
                  <input
                    v-model.number="tagMaxPerPhoto"
                    type="number"
                    min="1"
                    max="20"
                    step="1"
                    class="h-8 w-24 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  class="h-8 rounded-md bg-brand-500 px-3 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
                  :disabled="tagPolicyBusy"
                  @click="onSaveTagPolicy"
                >
                  {{ tagPolicyBusy ? '保存中…' : '保存标签策略' }}
                </button>
              </div>
              <p class="mt-2 text-[10px] leading-4 text-fg-tertiary">
                模型未返回置信度时按 1 处理；旧模型返回字符串数组仍兼容。置信度过滤只在模型
                返回对象标签时生效。
              </p>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">视觉打标</h3>
                <UBadge v-if="aiCfg?.vision.configured" variant="success">已配置</UBadge>
                <UBadge v-else variant="neutral">未配置</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                让模型看图生成摘要与标签（右键「AI 摘要与标签」）。DeepSeek 4.1
                起官方模型支持视觉，默认模型名已填好，沿用上方同一把 API Key
                开箱即用；用托管平台（如 SiliconFlow 跑开源 VL 权重）时改模型名/
                端点即可。图片只以库内缩略图出库（重编码 ≤768px / 200KB），原图不出库。
              </p>
              <div class="mt-3 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
                <span class="text-xs text-fg-secondary">启用</span>
                <div class="flex items-center gap-2">
                  <USwitch v-model="visionEnabledInput" />
                  <span class="text-[11px] text-fg-tertiary">开启后位图素材出现看图打标入口</span>
                </div>
              </div>
              <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
                <span class="text-xs text-fg-secondary">入库自动</span>
                <div class="flex items-center gap-2">
                  <USwitch v-model="autoVisionInput" :disabled="!visionEnabledInput" />
                  <span class="text-[11px] text-fg-tertiary">
                    新导入的位图完成后自动打标；每张 1 次视觉调用，按模型实际 token 计费
                  </span>
                </div>
              </div>
              <p class="col-start-2 text-[11px] leading-relaxed text-fg-tertiary">
                默认关闭，开启前建议先用小批量手动试跑；关闭视觉档会同时关闭自动打标。
              </p>
              <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
                <span class="text-xs text-fg-secondary">模型名</span>
                <input
                  v-model="visionModelInput"
                  type="text"
                  placeholder="默认 deepseek-4.1（留空 = 未配置视觉）"
                  autocomplete="off"
                  class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
              </div>
              <div class="mt-1 grid grid-cols-[64px_1fr] items-center gap-x-3 py-1">
                <span class="text-xs text-fg-secondary">端点</span>
                <input
                  v-model="visionEndpointInput"
                  type="text"
                  placeholder="留空用 DeepSeek 主端点；托管平台填 base URL（如 https://api.siliconflow.cn/v1）"
                  autocomplete="off"
                  class="h-8 min-w-0 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
              </div>
              <p class="col-start-2 text-[11px] leading-relaxed text-fg-tertiary">
                非 localhost 端点必须使用 HTTPS；http 仅允许 127.0.0.1 / localhost / [::1]（本机
                Ollama、LM Studio 等）。
              </p>
              <div class="mt-2 flex items-center gap-2">
                <UButton size="sm" :loading="visionBusy" @click="onSaveVision">保存</UButton>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="visionBusy"
                  :disabled="!aiCfg?.vision.configured"
                  @click="onTestVision"
                  >测试连接</UButton
                >
                <span
                  v-if="visionTest"
                  class="min-w-0 flex-1 truncate text-[11px] text-fg-tertiary"
                >
                  {{ visionTest }}
                </span>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">调用统计</h3>
                <UBadge variant="neutral">{{ aiUsage?.calls ?? 0 }} 次</UBadge>
                <UBadge v-if="aiUsage?.failures" variant="warning">
                  失败 {{ aiUsage.failures }}
                </UBadge>
                <UBadge v-if="aiUsage?.budgetExceeded" variant="warning">预算已用完</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                按库记录最近 1,000 次文本/视觉调用（只记 token、耗时、成功与否，不记正文和路径）。
                填入模型单价后估算金额；单价因厂商/模型而异，请以账单为准。
              </p>
              <div class="mt-3 grid grid-cols-4 gap-2 text-center">
                <div class="rounded-md bg-surface-0 px-2 py-2">
                  <div class="text-sm font-medium text-fg-primary">
                    {{ aiUsage?.promptTokens ?? 0 }}
                  </div>
                  <div class="text-[10px] text-fg-tertiary">输入 token</div>
                </div>
                <div class="rounded-md bg-surface-0 px-2 py-2">
                  <div class="text-sm font-medium text-fg-primary">
                    {{ aiUsage?.completionTokens ?? 0 }}
                  </div>
                  <div class="text-[10px] text-fg-tertiary">输出 token</div>
                </div>
                <div class="rounded-md bg-surface-0 px-2 py-2">
                  <div class="text-sm font-medium text-fg-primary">
                    {{ aiUsage?.avgLatencyMs ?? 0 }}ms
                  </div>
                  <div class="text-[10px] text-fg-tertiary">平均延迟</div>
                </div>
                <div class="rounded-md bg-surface-0 px-2 py-2">
                  <div class="text-sm font-medium text-fg-primary">
                    ¥{{ (aiUsage?.estimatedCost ?? 0).toFixed(4) }}
                  </div>
                  <div class="text-[10px] text-fg-tertiary">估算成本</div>
                </div>
              </div>
              <div class="mt-2 grid grid-cols-2 gap-2">
                <div
                  class="flex items-center justify-between rounded-md bg-surface-0 px-2 py-1.5 text-[11px]"
                >
                  <span class="text-fg-secondary">文本任务</span>
                  <span class="text-fg-tertiary">
                    {{ aiUsage?.byTask?.text.calls ?? 0 }} 次 · ¥{{
                      (aiUsage?.byTask?.text.estimatedCost ?? 0).toFixed(4)
                    }}
                  </span>
                </div>
                <div
                  class="flex items-center justify-between rounded-md bg-surface-0 px-2 py-1.5 text-[11px]"
                >
                  <span class="text-fg-secondary">视觉任务</span>
                  <span class="text-fg-tertiary">
                    {{ aiUsage?.byTask?.vision.calls ?? 0 }} 次 · ¥{{
                      (aiUsage?.byTask?.vision.estimatedCost ?? 0).toFixed(4)
                    }}
                  </span>
                </div>
              </div>
              <div v-if="aiUsage?.byModel?.length" class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="m in aiUsage.byModel"
                  :key="m.model"
                  class="rounded bg-surface-0 px-2 py-0.5 text-[10px] text-fg-tertiary"
                >
                  {{ m.model }} · {{ m.calls }} 次 · ¥{{ m.estimatedCost.toFixed(4) }}
                </span>
              </div>
              <div
                class="mt-3 flex items-center justify-between gap-3 rounded-md bg-surface-0 px-3 py-2"
              >
                <div>
                  <div class="text-[11px] font-medium text-fg-primary">仅本地处理</div>
                  <div class="text-[10px] text-fg-tertiary">
                    开启后停用所有远程文本/视觉请求；OCR、向量索引等本机能力不受影响
                  </div>
                </div>
                <USwitch v-model="aiLocalOnly" @update:model-value="onToggleLocalOnly" />
              </div>
              <div class="mt-3 rounded-md bg-surface-0 px-3 py-2">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <div class="text-[11px] font-medium text-fg-primary">本地模型检测</div>
                    <div class="text-[10px] text-fg-tertiary">
                      探测 Ollama / LM Studio / llama.cpp；可填入视觉 endpoint，或把文本任务切到本地
                    </div>
                    <div class="mt-1 text-[10px] text-fg-tertiary">
                      当前文本模型：{{ aiCfg?.text.label ?? 'DeepSeek' }} ·
                      {{ aiCfg?.text.model ?? 'deepseek-chat' }}
                      <button
                        v-if="aiCfg?.text.kind === 'local'"
                        type="button"
                        class="ml-1 text-brand-600 hover:underline"
                        @click="onUseDeepSeekText"
                      >
                        切回 DeepSeek
                      </button>
                    </div>
                    <label
                      v-if="textProvider !== 'deepseek'"
                      class="mt-1 flex items-center gap-1.5 text-[10px] text-fg-tertiary"
                    >
                      <input
                        type="checkbox"
                        :checked="textFallback"
                        @change="onToggleTextFallback(($event.target as HTMLInputElement).checked)"
                      />
                      本地失败时回退 DeepSeek（会产生远程费用）
                    </label>
                  </div>
                  <UButton size="sm" :loading="probingLocalModels" @click="onProbeLocalModels">
                    检测
                  </UButton>
                </div>
                <div v-if="localModels.some((p) => p.available)" class="mt-2 space-y-1">
                  <div
                    v-for="p in localModels.filter((x) => x.available)"
                    :key="p.id"
                    class="flex items-center justify-between gap-2 rounded bg-surface-1 px-2 py-1 text-[10px]"
                  >
                    <span class="text-fg-secondary">
                      {{ p.name }} ·
                      {{ p.models.length ? p.models.slice(0, 3).join('、') : '无模型' }}
                    </span>
                    <span class="flex shrink-0 items-center gap-2">
                      <button
                        v-if="p.id === 'ollama'"
                        type="button"
                        class="text-brand-600 hover:underline disabled:opacity-50"
                        :disabled="pullingLocalModel"
                        @click="onPullLocalModel"
                      >
                        {{ pullingLocalModel ? '拉取中…' : '拉取推荐模型' }}
                      </button>
                      <button
                        type="button"
                        class="text-brand-600 hover:underline"
                        @click="visionEndpointInput = p.endpoint"
                      >
                        填入视觉 endpoint
                      </button>
                      <button
                        v-if="p.models.length"
                        type="button"
                        class="text-brand-600 hover:underline"
                        @click="onUseLocalText(p)"
                      >
                        设为文本模型
                      </button>
                    </span>
                  </div>
                </div>
                <div
                  v-else-if="probedLocalModels && !probingLocalModels"
                  class="mt-2 text-[10px] text-fg-tertiary"
                >
                  未检测到本地服务；启动后再点“检测”。
                </div>
              </div>
              <p class="mt-2 text-[10px] leading-4 text-fg-tertiary">
                数据去向：文本与视觉请求只发往你在本页配置的 endpoint；向量索引在本地 CLIP
                模型完成，不上传图片。
              </p>
              <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-fg-tertiary">
                <span>预算上限 ¥</span>
                <input
                  v-model.number="aiBudget"
                  type="number"
                  min="0"
                  step="1"
                  class="h-7 w-24 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <UButton size="sm" :loading="usageBusy" @click="onSaveAiBudget">保存预算</UButton>
                <span>0 = 不限额；达到上限后 AI 调用会被拦下</span>
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-fg-tertiary">
                <span>输入价 ¥/百万 token</span>
                <input
                  v-model.number="priceIn"
                  type="number"
                  min="0"
                  step="0.01"
                  class="h-7 w-20 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <span>输出价 ¥/百万 token</span>
                <input
                  v-model.number="priceOut"
                  type="number"
                  min="0"
                  step="0.01"
                  class="h-7 w-20 rounded-md border border-line-default bg-surface-0 px-2 text-xs text-fg-primary focus:border-brand-500 focus:outline-none"
                />
                <UButton size="sm" :loading="usageBusy" @click="onSaveAiPricing">保存单价</UButton>
                <UButton size="sm" variant="secondary" :loading="usageBusy" @click="loadAiUsage"
                  >刷新</UButton
                >
                <UButton size="sm" variant="secondary" :loading="usageBusy" @click="onClearAiUsage"
                  >清空记录</UButton
                >
              </div>
              <div v-if="aiUsage?.recent.length" class="mt-3 flex flex-col gap-1">
                <div
                  v-for="e in aiUsage.recent.slice(0, 8)"
                  :key="e.at"
                  class="flex items-center gap-2 rounded-md bg-surface-0 px-2 py-1 text-[11px]"
                >
                  <span class="w-12 shrink-0 text-fg-tertiary">
                    {{ e.task === 'vision' ? '视觉' : '文本' }}
                  </span>
                  <span class="min-w-0 flex-1 truncate text-fg-secondary">{{ e.model }}</span>
                  <span class="shrink-0 text-fg-tertiary"
                    >{{ e.prompt }}/{{ e.completion }} tok</span
                  >
                  <span class="w-14 shrink-0 text-right text-fg-tertiary"
                    >{{ e.durationMs }}ms</span
                  >
                  <span :class="e.ok ? 'text-success-600' : 'text-danger-600'">
                    {{ e.ok ? '成功' : '失败' }}
                  </span>
                </div>
              </div>
              <p v-else class="mt-3 text-[11px] text-fg-tertiary">还没有调用记录。</p>
            </section>
          </template>

          <!-- ════════ 插件（Leaf 增值） ════════ -->
          <template v-else-if="activeTab === 'plugins'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">已安装插件</h3>
                <UBadge variant="brand">{{ plugins.length }}</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                插件在隔离沙箱中运行；管理面板见工具栏 ⚡ 入口（可添加自定义插件目录）。
              </p>
              <div v-if="plugins.length > 0" class="mt-3 flex flex-col gap-1">
                <div
                  v-for="p in plugins"
                  :key="p.id"
                  class="flex items-center gap-2 rounded-md bg-surface-0 px-3 py-1.5 text-xs"
                >
                  <span class="min-w-0 flex-1 truncate text-fg-primary" :title="p.id">
                    {{ p.name }}
                  </span>
                  <span class="shrink-0 text-[10px] text-fg-muted">v{{ p.version }}</span>
                  <span class="shrink-0 text-[10px] text-fg-tertiary">
                    {{ PLUGIN_CATEGORY_LABELS[p.category] ?? p.category }}
                  </span>
                </div>
              </div>
              <p v-else class="mt-3 text-[11px] text-fg-tertiary">
                暂无插件。将插件目录放入 <code>userData/plugins/</code> 后刷新。
              </p>
            </section>
          </template>

          <!-- ════════ 剪藏（Leaf 增值，Eagle 开发者 API Token 同形态） ════════ -->
          <template v-else-if="activeTab === 'clip'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="flex items-center gap-2">
                <h3 class="text-xs font-medium text-fg-primary">剪藏服务</h3>
                <UBadge v-if="clipRunning" variant="success">运行中</UBadge>
                <UBadge v-else variant="neutral">未运行</UBadge>
              </div>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                在 Chrome 扩展（开发者模式加载 extension/
                目录）中填入以下信息，即可右键存图入素材库。
              </p>

              <div class="mt-3 flex items-center gap-2">
                <div
                  class="flex h-8 min-w-0 flex-1 items-center rounded-md border border-line-subtle bg-surface-0 px-3"
                >
                  <code class="truncate text-xs text-fg-primary">{{ clipTokenMasked }}</code>
                </div>
                <button
                  type="button"
                  class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
                  :title="clipShowToken ? '隐藏 Token' : '显示 Token'"
                  aria-label="显示或隐藏 Token"
                  @click="clipShowToken = !clipShowToken"
                >
                  <AppIcon :icon="clipShowToken ? 'ic_eye' : 'preferences/ic-copy'" :size="14" />
                </button>
                <button
                  type="button"
                  class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
                  title="复制 Token"
                  aria-label="复制 Token"
                  @click="copyClipField(clipToken ?? '', 'Token')"
                >
                  <AppIcon icon="preferences/ic-copy" :size="14" />
                </button>
                <UButton
                  size="sm"
                  variant="secondary"
                  :loading="clipRegenerating"
                  @click="onRegenerateClipToken"
                >
                  重新生成
                </UButton>
              </div>

              <div class="mt-2 flex items-center gap-2">
                <div
                  class="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-subtle bg-surface-0 px-3"
                >
                  <AppIcon icon="preferences/ic-link" :size="13" class="shrink-0 text-fg-muted" />
                  <span class="truncate text-xs text-fg-secondary">
                    {{ clipServiceUrl || 'http://localhost:' + (clipPort ?? '—') + '/' }}
                  </span>
                </div>
                <button
                  type="button"
                  class="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  :disabled="!clipServiceUrl"
                  :title="clipServiceUrl ? '复制服务地址' : '剪藏服务未运行'"
                  aria-label="复制服务地址"
                  @click="copyClipField(clipServiceUrl, '服务地址')"
                >
                  <AppIcon icon="preferences/ic-copy" :size="14" />
                </button>
              </div>
              <p class="mt-2 text-[11px] text-fg-tertiary">
                服务端口：{{ clipPort ?? '—' }} · Token 是访问凭据，重新生成后需在扩展中同步更新
              </p>

              <!-- I-10：MCP 最小权限 Token -->
              <div class="mt-3 rounded-md border border-line-subtle bg-surface-0 p-3">
                <div class="flex items-center justify-between gap-2">
                  <h4 class="text-[11px] font-medium text-fg-primary">MCP 最小权限 Token</h4>
                  <span class="text-[10px] text-fg-tertiary">主 Token 拥有全部权限</span>
                </div>
                <p class="mt-1 text-[10px] leading-4 text-fg-tertiary">
                  给不同 Agent
                  发放只读/写标签/导入/整理权限，可设过期时间并随时撤销；明文只在创建时显示一次。
                </p>

                <div class="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    v-model="clipTokenName"
                    type="text"
                    maxlength="40"
                    placeholder="Token 名称（如 Claude 只读）"
                    class="h-8 min-w-40 flex-1 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary outline-none focus:border-brand-400"
                  />
                  <div class="flex items-center gap-1 text-[11px] text-fg-secondary">
                    <span>有效期</span>
                    <select
                      v-model.number="clipTokenDays"
                      class="h-8 rounded-md border border-line-subtle bg-surface-1 px-2 text-xs text-fg-primary"
                    >
                      <option :value="7">7 天</option>
                      <option :value="30">30 天</option>
                      <option :value="90">90 天</option>
                      <option :value="null">永久</option>
                    </select>
                  </div>
                  <UButton
                    size="sm"
                    variant="secondary"
                    :loading="clipCreating"
                    @click="onCreateClipToken"
                  >
                    创建
                  </UButton>
                </div>

                <div class="mt-2 flex flex-wrap gap-3">
                  <label
                    v-for="scope in clipScopeOptions"
                    :key="scope.id"
                    class="flex items-center gap-1.5 text-[11px]"
                    :class="scope.id === 'read' ? 'text-fg-tertiary' : 'text-fg-secondary'"
                  >
                    <input
                      type="checkbox"
                      :checked="clipTokenScopes.includes(scope.id)"
                      :disabled="scope.id === 'read'"
                      @change="toggleClipScope(scope.id)"
                    />
                    <span>{{ scope.label }}</span>
                  </label>
                </div>

                <div
                  v-if="clipNewToken"
                  class="mt-2 rounded border border-green-500/30 bg-green-500/5 p-2"
                >
                  <p class="text-[10px] text-green-600">新 Token（只显示这一次）：</p>
                  <div class="mt-1 flex items-center gap-2">
                    <code class="min-w-0 flex-1 truncate text-[11px] text-fg-primary">{{
                      clipNewToken
                    }}</code>
                    <button
                      type="button"
                      class="rounded px-2 py-1 text-[10px] text-brand-600 hover:bg-surface-hover"
                      @click="copyClipField(clipNewToken ?? '', 'Token')"
                    >
                      复制
                    </button>
                  </div>
                </div>

                <ul v-if="clipTokens.length > 0" class="mt-2 space-y-1">
                  <li
                    v-for="t in clipTokens"
                    :key="t.id"
                    class="flex items-center justify-between gap-2 rounded border border-line-subtle px-2 py-1 text-[11px]"
                  >
                    <div class="min-w-0">
                      <span class="font-medium text-fg-primary">{{ t.name }}</span>
                      <span class="ml-1 text-fg-tertiary">
                        {{ t.scopes.join(' / ') }} ·
                        {{
                          t.expiresAt
                            ? new Date(t.expiresAt).toLocaleDateString() + ' 到期'
                            : '永久'
                        }}
                        <template v-if="t.revokedAt"> · 已撤销</template>
                        <template v-else-if="t.expired"> · 已过期</template>
                      </span>
                    </div>
                    <button
                      v-if="!t.revokedAt"
                      type="button"
                      class="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-red-500 hover:bg-red-500/10"
                      @click="onRevokeClipToken(t.id)"
                    >
                      撤销
                    </button>
                  </li>
                </ul>
              </div>

              <!-- I-11：鉴权失败与来源（内存审计，重启清空） -->
              <div class="mt-3 rounded-md border border-line-subtle bg-surface-0 p-3">
                <div class="flex items-center justify-between gap-2">
                  <h4 class="text-[11px] font-medium text-fg-primary">鉴权与来源</h4>
                  <span class="text-[10px] text-fg-tertiary">
                    成功 {{ clipAudit.clients.length }} 个来源 · 失败/封禁
                    {{ clipAudit.events.length }} 次
                  </span>
                </div>
                <p v-if="clipAudit.clients.length === 0" class="mt-1 text-[11px] text-fg-tertiary">
                  还没有带正确 Token 的请求。扩展首次连接后会显示在这里。
                </p>
                <ul v-else class="mt-1 space-y-0.5 text-[11px] text-fg-secondary">
                  <li v-for="c in clipAudit.clients.slice(0, 3)" :key="c.remote">
                    <span class="text-fg-primary">{{ c.remote }}</span>
                    · {{ c.count }} 次 · 最近 {{ new Date(c.lastSeen).toLocaleTimeString() }}
                  </li>
                </ul>
                <p
                  v-if="clipRecentEvents.length > 0"
                  class="mt-2 text-[10px] leading-4 text-fg-tertiary"
                >
                  最近失败：
                  <span v-for="(e, i) in clipRecentEvents" :key="i">
                    {{ new Date(e.at).toLocaleTimeString() }} {{ e.remote }} {{ e.path
                    }}{{ i < clipRecentEvents.length - 1 ? '；' : '' }}
                  </span>
                </p>
              </div>
            </section>
          </template>

          <!-- ════════ 开发者选项 ════════ -->
          <template v-else-if="activeTab === 'developer'">
            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">日志</h3>
              <div class="grid grid-cols-[96px_1fr] items-center gap-x-4 py-1.5">
                <span class="text-xs text-fg-secondary">日志模式</span>
                <div class="flex items-center gap-10">
                  <button
                    v-for="t in telemetryOptions"
                    :key="t.id"
                    type="button"
                    role="radio"
                    :aria-checked="telemetryMode === t.id"
                    class="flex items-center gap-1.5 text-xs text-fg-primary"
                    :title="t.description"
                    @click="onSelectTelemetry(t.id)"
                  >
                    <span
                      class="flex size-3.5 items-center justify-center rounded-full border"
                      :class="telemetryMode === t.id ? 'border-brand-500' : 'border-line-strong'"
                    >
                      <span
                        class="size-1.5 rounded-full"
                        :class="telemetryMode === t.id ? 'bg-brand-500' : ''"
                      />
                    </span>
                    {{ t.label }}
                  </button>
                </div>
              </div>
              <div class="flex items-center justify-between py-1.5">
                <span class="text-xs text-fg-secondary">导出日志</span>
                <UButton size="sm" variant="secondary" @click="onOpenLogPreview"
                  >预览并导出</UButton
                >
              </div>
              <div class="flex items-center justify-between py-1.5">
                <div class="min-w-0">
                  <span class="text-xs text-fg-secondary">诊断包</span>
                  <p class="mt-0.5 text-[11px] text-fg-tertiary">
                    运行环境 + 脱敏日志 + 数据库体量与 quick_check
                  </p>
                </div>
                <UButton size="sm" variant="secondary" @click="onExportDiagnostics">导出</UButton>
              </div>
              <div class="flex items-start justify-between gap-4 border-t border-line-subtle py-2">
                <div class="min-w-0">
                  <span class="text-xs text-fg-secondary">本地崩溃报告</span>
                  <p class="mt-0.5 text-[11px] leading-5 text-fg-tertiary">
                    默认关闭。开启后主进程崩溃只写本地 JSON（错误栈 + 最近 100 条脱敏日志， 保留 10
                    份），不上传；可在诊断时随包提供。
                  </p>
                </div>
                <USwitch
                  size="sm"
                  :model-value="crashReporting"
                  aria-label="本地崩溃报告"
                  @update:model-value="onToggleCrashReporting"
                />
              </div>
              <div class="flex items-center justify-between py-1.5">
                <span class="text-xs text-fg-secondary">崩溃包（{{ crashCount }}）</span>
                <UButton size="sm" variant="ghost" @click="onOpenCrashDir">打开目录</UButton>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <h3 class="mb-3 text-xs font-medium text-fg-primary">数据目录</h3>
              <div class="flex items-center justify-between gap-4 py-1.5">
                <div class="min-w-0">
                  <p class="text-xs text-fg-primary">库文件</p>
                  <p
                    class="mt-0.5 truncate text-[11px] text-fg-tertiary"
                    :title="systemInfo?.dbPath"
                  >
                    {{ systemInfo?.dbPath || '…' }}
                  </p>
                </div>
                <UButton size="sm" variant="secondary" @click="onOpenDataDir">打开目录</UButton>
              </div>
            </section>

            <section class="mb-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
              <div class="mb-3 flex items-center justify-between">
                <h3 class="text-xs font-medium text-fg-primary">性能</h3>
                <UButton size="sm" variant="ghost" :loading="perfLoading" @click="loadPerfStats">
                  刷新
                </UButton>
              </div>
              <div v-if="perfStats" class="grid grid-cols-2 gap-2 text-[11px] text-fg-secondary">
                <div class="rounded-md bg-surface-1 px-3 py-2">
                  <span class="block text-fg-tertiary">主进程内存</span>
                  {{ formatBytes(perfStats.rssBytes) }}（堆
                  {{ formatBytes(perfStats.heapUsedBytes) }}）
                </div>
                <div class="rounded-md bg-surface-1 px-3 py-2">
                  <span class="block text-fg-tertiary">CPU（进程均值）</span>
                  {{ perfStats.cpuPercent.toFixed(1) }}%
                </div>
                <div class="rounded-md bg-surface-1 px-3 py-2">
                  <span class="block text-fg-tertiary">数据库</span>
                  {{ formatBytes(perfStats.dbBytes) }}
                  <span v-if="perfStats.walBytes > 0"
                    >+ WAL {{ formatBytes(perfStats.walBytes) }}</span
                  >
                </div>
                <div class="rounded-md bg-surface-1 px-3 py-2">
                  <span class="block text-fg-tertiary">素材数</span>
                  {{ perfStats.photoCount.toLocaleString() }}
                </div>
              </div>
              <p v-else class="text-[11px] text-fg-tertiary">点「刷新」采样当前进程与库体积。</p>
              <p class="mt-2 text-[11px] leading-5 text-fg-tertiary">
                10 万条搜索基准在 CI 的 bench job 跑（p95 / 插入吞吐 / 堆增量超阈值即红）；
                这里只反映当前会话，不写入磁盘。
              </p>
              <div
                class="mt-3 rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-[11px] text-fg-secondary"
              >
                <div class="mb-1 flex items-center justify-between">
                  <span class="text-fg-tertiary">视频引擎（FFmpeg）</span>
                  <UButton size="sm" variant="ghost" @click="loadFfmpegInfo">重新探测</UButton>
                </div>
                <p v-if="ffmpegInfo">
                  {{ ffmpegInfo.version ? `v${ffmpegInfo.version}` : '未识别版本' }} · AV1 解码{{
                    ffmpegInfo.av1Decode ? '可用' : '不可用'
                  }}
                  · HDR 色调映射{{ ffmpegInfo.hdrTonemap ? '可用' : '不可用' }}
                  <span class="block truncate text-fg-muted" :title="ffmpegInfo.path">{{
                    ffmpegInfo.path
                  }}</span>
                  <span v-if="ffmpegInfo.error" class="text-amber-600">{{ ffmpegInfo.error }}</span>
                </p>
                <p v-else class="text-fg-muted">探测中…</p>
              </div>
            </section>

            <p class="pb-1 text-center text-[11px] text-fg-muted">
              Leaf · v{{ appVersion }} · 本地优先 / 开源
            </p>
          </template>
        </div>

        <!-- 底部操作条（Eagle 同位同序） -->
        <footer class="flex items-center justify-end gap-2 border-t border-line-default px-4 py-3">
          <UButton size="sm" variant="primary" @click="onSaveSettings">保存设置</UButton>
          <UButton size="sm" variant="secondary" @click="goBack">应用</UButton>
        </footer>
      </section>
    </div>

    <!-- I-13：导出前预览。条目在写入日志时已脱敏，这里再让用户肉眼确认一次 -->
    <UModal v-model="logPreviewOpen" title="导出日志前确认" size="md">
      <div v-if="logPreview" class="space-y-3 text-xs text-fg-secondary">
        <p>
          内存中最近 <b class="text-fg-primary">{{ logPreview.total }}</b> 条：错误
          {{ logPreview.error }} · 警告 {{ logPreview.warn }} · 信息 {{ logPreview.info }}。
          导出时会自动把 home/userData 路径、URL token、Authorization/Bearer 替换为 ~ /
          &lt;userData&gt; / &lt;redacted&gt;。
        </p>
        <label class="flex items-center gap-2 rounded-md border border-line-subtle px-3 py-2">
          <input v-model="logOnlyErrors" type="checkbox" />
          <span>只导出错误（{{ logPreview.error }} 条）</span>
        </label>
        <div>
          <p class="mb-1 text-[11px] text-fg-tertiary">最近 5 条（已脱敏）</p>
          <ul class="max-h-56 space-y-1 overflow-y-auto rounded-md bg-surface-1 p-2 font-mono">
            <li v-for="(entry, i) in logPreview.sample" :key="i" class="leading-5">
              <span class="text-fg-tertiary">{{ new Date(entry.ts).toLocaleTimeString() }}</span>
              <span
                class="mx-1"
                :class="entry.level === 'error' ? 'text-danger' : 'text-fg-secondary'"
                >{{ entry.level }}</span
              >
              <span class="text-fg-tertiary">[{{ entry.scope }}]</span>
              <span class="break-all text-fg-primary">{{ entry.msg }}</span>
            </li>
          </ul>
        </div>
      </div>
      <div class="mt-4 flex justify-end gap-2">
        <UButton size="sm" variant="secondary" @click="logPreviewOpen = false">取消</UButton>
        <UButton size="sm" variant="primary" @click="onExportLogs">导出</UButton>
      </div>
    </UModal>
  </div>
</template>
