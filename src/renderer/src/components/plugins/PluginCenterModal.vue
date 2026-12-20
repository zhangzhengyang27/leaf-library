<script setup lang="ts">
import { NInput, NButton } from 'naive-ui'
/**
 * PluginCenterModal · 插件中心（P1 离线核心，D-025）
 *
 * Eagle 4.0 插件中心的像素级复刻（蓝本：eagle asar app/js/directives/plugin-center.html
 * + app.css 全部 .plugin-center 规则实测值），自绘 fixed 容器替代 UModal：
 *
 *   容器     1080×800（max-width calc(100%-40px) / max-height calc(100%-60px)），
 *            圆角 10 + border + shadow，打开动画 pluginCenterPopup：scale .96→1（150ms）
 *   overlay  bg-overlay + backdrop blur；点 overlay 关闭，面板内点击不冒泡
 *   双页     page.list / page.detail 绝对定位铺满；list 自 -100%、detail 自 +100%
 *            滑入（200ms cubic-bezier(0.4,0,0.22,1)，即 Eagle --timing-function-super）
 *   list 页  左栏 198px（标题 48 高 / 搜索框 36 高 / 分类行 32 高 + 主色计数徽标，
 *            update 分类 margin-top 20 + 分割线）｜右栏 surface-3 圆角 8 margin 8px 0，
 *            header 高 48 底部分割，插件行 padding 12px 8px gap 12px、logo 40×40 圆角 10
 *            右下 14px 状态圆点、名称 13 粗 + 版本 mono 12 半透明、desc 12 单行截断、
 *            more 区按钮 min-width 88 高 32（主色安装 / 灰已安装·禁用中）
 *   detail 页左栏 280px（plugin-card 居中：大 logo 80×80 圆角 20、名称 16 粗、描述 13/18、
 *            整宽按钮 + props 属性表）｜右栏 header 换 back + segmented-tabs（指示滑块
 *            200ms 滑动）+ close，tabs-container 为 plugin-intro（14px/1.7）与版本记录
 *
 * 业务语义与 P1 完全一致（本次只改形态）：
 *   - 数据源 usePluginRegistry（全量含禁用）+ window.api.plugins.listBuiltin（未安装内置项）
 *   - 「安装」= 安装内置（过 requestConfirm）；「已安装」点击 = 禁用、「禁用中」点击 = 启用
 *   - 详情页整宽按钮同状态机 + 「卸载」（danger，requestConfirm 确认）
 *   - 「导入 .leafplugin…」两段式导入（选文件 → inspect → 权限确认 → 落盘），Leaf 独有，
 *     放列表页左栏底部（button-grey 弱化）
 *   - 分类 tab 照 Eagle 全量视觉（slugs：all/ai-tools/image/productivity/converter/format/
 *     video/inspector/others + update），Leaf 实际类别映射：inspector→inspector、
 *     format→format、window→productivity（工具窗口≈效率）、development→others；
 *     没有内容的分类计数 0 也保留
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '@components/AppIcon.vue'
import { useToast } from '@composables/useToast'
import { usePluginRegistry } from '@renderer/composables/usePluginRegistry'
import { isEscTop, popEscScope, pushEscScope } from '@renderer/utils/escStack'
import { PLUGIN_CATEGORY_LABELS } from '@renderer/types/plugin'
import type { PluginCategory } from '@renderer/types/plugin'
import { describePluginPermissions } from '@renderer/utils/pluginPayload'
import { useDialogs } from '@views/photos/composables/useDialogs'
import illuSearchEmptyLight from '../../assets/illustrations/plugin-search-empty-light.svg'
import illuSearchEmptyDark from '../../assets/illustrations/plugin-search-empty-dark.svg'
import statusInstalledDot from '../../assets/icons/plugin-status-installed.svg'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const { plugins, reload, setEnabled } = usePluginRegistry()
const toast = useToast()
const dialogs = useDialogs()

/** 当前是否暗色（useTheme 只在 html 上切 .dark，观察之；空态插图/滑块底色随主题） */
const isDark = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
)
let themeObserver: MutationObserver | null = null
onMounted(() => {
  themeObserver = new MutationObserver(() => {
    isDark.value = document.documentElement.classList.contains('dark')
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
})
onBeforeUnmount(() => {
  themeObserver?.disconnect()
  themeObserver = null
})

import {
  CATEGORIES,
  catIconOf,
  describeLauncherPermissions,
  filterLauncherPlugins,
  slugOf
} from './pluginCenterModel'
import type { CategorySlug, LauncherPluginFilter, RowItem, RegistryRow } from './pluginCenterModel'
import type {
  FrondPluginMarketItem,
  InstalledFrondPlugin
} from '@shared/frond/wire/plugins'

const registryRaw = ref<RegistryRow[]>([])

const builtinRaw = ref<
  Array<{
    id: string
    name: string
    version: string
    category: string
    entry: string
    description?: string
    permissions?: string[]
  }>
>([])

/** 示例插件不上货架，保留在仓库供开发者参考：id 以 hello- 开头的内置件一律不展示 */
const HIDDEN_EXAMPLE_PREFIX = 'hello-'

/** 内置未安装列表（filteredBuiltin）：剔除 hello-* 示例件后的可上架项 */
const filteredBuiltin = computed(() =>
  builtinRaw.value.filter((b) => !b.id.startsWith(HIDDEN_EXAMPLE_PREFIX))
)

/** 来源 → props「开发者」行文案（Leaf 无在线作者体系） */
const SOURCE_LABEL: Record<RowItem['source'], string> = {
  builtin: 'Leaf 内置',
  imported: '本地导入',
  dev: '开发者目录',
  registry: '在线目录'
}

const allRows = computed<RowItem[]>(() => {
  const byName = (a: RowItem, b: RowItem): number => a.name.localeCompare(b.name)
  const installedRows: RowItem[] = plugins.value.map((p) => ({
    id: p.id,
    name: p.name,
    version: p.version,
    description: p.description,
    category: p.category,
    installed: true,
    enabled: p.enabled,
    source: p.source,
    permissions: p.permissions ?? [],
    entry: p.entry
  }))
  const installedIds = new Set(plugins.value.map((p) => p.id))
  const builtinRows: RowItem[] = filteredBuiltin.value
    .filter((b) => !installedIds.has(b.id))
    .map((b) => ({
      id: b.id,
      name: b.name,
      version: b.version,
      description: b.description,
      category: b.category as PluginCategory,
      installed: false,
      enabled: false,
      source: 'builtin' as const,
      permissions: b.permissions ?? [],
      entry: b.entry
    }))
  const registryRows: RowItem[] = registryRaw.value
    .filter((r) => !installedIds.has(r.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      version: r.version,
      description: r.description,
      category: r.category ?? 'inspector',
      installed: false,
      enabled: false,
      source: 'registry' as const,
      permissions: r.permissions ?? [],
      entry: '',
      url: r.url,
      sha256: r.sha256
    }))
  return [...installedRows.sort(byName), ...builtinRows.sort(byName), ...registryRows.sort(byName)]
})

const query = ref('')
const activeSlug = ref<CategorySlug>('all')
const activeCategory = computed(
  () => CATEGORIES.find((c) => c.slug === activeSlug.value) ?? CATEGORIES[0]
)

function selectCategory(slug: CategorySlug): void {
  activeSlug.value = slug
}

/** 分类计数徽标：全部=总量、update=待更新数（Leaf 无更新源恒 0），空分类显示 0 保留 */
const categoryCounts = computed<Record<CategorySlug, number>>(() => {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.slug, 0])) as Record<
    CategorySlug,
    number
  >
  for (const row of allRows.value) counts[slugOf(row.category)]++
  counts.all = allRows.value.length
  counts.update = 0
  return counts
})

/** 列表结果：分类 + 关键词过滤（Eagle resultList 语义） */
const resultList = computed<RowItem[]>(() => {
  const q = query.value.trim().toLowerCase()
  const slug = activeSlug.value
  return allRows.value.filter((row) => {
    if (slug === 'update') return false // Leaf 无更新源，待更新分类恒空
    if (slug !== 'all' && slugOf(row.category) !== slug) return false
    if (!q) return true
    return (
      row.name.toLowerCase().includes(q) ||
      row.id.toLowerCase().includes(q) ||
      (row.description ?? '').toLowerCase().includes(q)
    )
  })
})

// ─────────────────────────────────────────────────────────────
// 双页滑动：list ⇄ detail（Eagle page.list / page.detail.show）
// ─────────────────────────────────────────────────────────────

const activePage = ref<'list' | 'detail'>('list')
const selectedId = ref<string | null>(null)
const currentTab = ref<'overview' | 'logs'>('overview')

/** 详情行（从全量行取，不受列表过滤影响） */
const detail = computed<RowItem | null>(
  () => allRows.value.find((r) => r.id === selectedId.value) ?? null
)

function openDetail(row: RowItem): void {
  selectedId.value = row.id
  currentTab.value = 'overview'
  activePage.value = 'detail'
  void nextTick(updateTabIndicator)
}

function backToList(): void {
  activePage.value = 'list'
}

// ── 分段式 tabs 滑动指示器（Eagle ng-style tabIndicatorStyle 的 Vue 实现）──
const tabsRef = ref<HTMLElement | null>(null)
const tabIndicator = ref<{ transform: string; width: string }>({
  transform: 'translateX(0px)',
  width: '0px'
})

function updateTabIndicator(): void {
  const container = tabsRef.value
  if (!container) return
  const active = container.querySelector<HTMLElement>('.tab.active')
  if (!active) return
  tabIndicator.value = {
    width: `${active.offsetWidth}px`,
    transform: `translateX(${active.offsetLeft}px)`
  }
}

function switchTab(tab: 'overview' | 'logs'): void {
  currentTab.value = tab
  void nextTick(updateTabIndicator)
}

// ─────────────────────────────────────────────────────────────
// 开合：overlay 关闭 / Esc（escStack 层级裁决，确认弹窗在其上时不抢）/ 打开刷新
// ─────────────────────────────────────────────────────────────

const searchRef = ref<HTMLInputElement | null>(null)
let escScope: symbol | null = null

// ─────────────────────────────────────────────────────────────
// 插件中心双 Tab：素材插件（Leaf PluginService）/ 启动器插件（Frond PluginRegistry）
// ─────────────────────────────────────────────────────────────
const centerTab = ref<'leaf' | 'launcher'>('leaf')
const launcherPlugins = ref<InstalledFrondPlugin[]>([])
const launcherInvalid = ref<Array<{ dir: string; reason: string }>>([])
const launcherRootDir = ref('')
const launcherLoading = ref(false)
const launcherFilter = ref<LauncherPluginFilter>('all')
const launcherBusy = ref(false)
const launcherUpdates = ref<Record<string, FrondPluginMarketItem>>({})

const LAUNCHER_FILTERS: Array<{ key: LauncherPluginFilter; name: string }> = [
  { key: 'all', name: '全部' },
  { key: 'enabled', name: '已启用' },
  { key: 'disabled', name: '已停用' }
]

const launcherFilterCounts = computed<Record<LauncherPluginFilter, number>>(() => {
  const total = launcherPlugins.value.length
  const enabled = launcherPlugins.value.filter((p) => p.enabled).length
  return { all: total, enabled, disabled: total - enabled }
})

const launcherRows = computed(() =>
  filterLauncherPlugins(launcherPlugins.value, query.value, launcherFilter.value)
)

const launcherDetail = computed<InstalledFrondPlugin | null>(() =>
  centerTab.value === 'launcher'
    ? (launcherPlugins.value.find((p) => p.id === selectedId.value) ?? null)
    : null
)

const launcherFilterName = computed(
  () => LAUNCHER_FILTERS.find((f) => f.key === launcherFilter.value)?.name ?? '全部'
)

async function loadLauncherPlugins(force = false): Promise<void> {
  launcherLoading.value = true
  try {
    const res = await window.api.frond.plugins.list(force)
    launcherPlugins.value = res.plugins
    launcherInvalid.value = res.invalid
    launcherRootDir.value = res.rootDir
  } catch (error) {
    toast.error('读取启动器插件失败', { description: (error as Error).message })
  } finally {
    launcherLoading.value = false
  }
}

function switchCenterTab(tab: 'leaf' | 'launcher'): void {
  if (centerTab.value === tab) return
  centerTab.value = tab
  query.value = ''
  selectedId.value = null
  activePage.value = 'list'
  currentTab.value = 'overview'
  if (tab === 'launcher') void loadLauncherPlugins(true)
  void nextTick(() => searchRef.value?.focus())
}

function refreshCurrent(): void {
  if (centerTab.value === 'launcher') void loadLauncherPlugins(true)
  else void refresh()
}

function openLauncherDetail(p: InstalledFrondPlugin): void {
  selectedId.value = p.id
  currentTab.value = 'overview'
  activePage.value = 'detail'
  void nextTick(updateTabIndicator)
}

async function toggleLauncherEnabled(p: InstalledFrondPlugin): Promise<void> {
  try {
    const ok = await window.api.frond.plugins.setEnabled(p.id, !p.enabled)
    if (!ok) {
      toast.error('启停失败', { description: `未找到启动器插件：${p.id}` })
      return
    }
    await loadLauncherPlugins(false)
    toast.success(p.enabled ? '已停用启动器插件' : '已启用启动器插件')
  } catch (error) {
    toast.error('启停失败', { description: (error as Error).message })
  }
}

async function openLauncherPlugin(p: InstalledFrondPlugin, cmd?: string): Promise<void> {
  if (!p.enabled) {
    toast.warning('插件已停用，请先启用后再打开')
    return
  }
  try {
    const ctx = await window.api.frond.plugins.open(p.id, cmd ?? p.commands[0]?.code)
    if (!ctx) {
      toast.error('打开插件失败', { description: '插件窗口未能创建' })
      return
    }
    close()
    toast.success(`已打开：${p.name}`)
  } catch (error) {
    toast.error('打开插件失败', { description: (error as Error).message })
  }
}

async function openLauncherDir(): Promise<void> {
  try {
    const ok = await window.api.frond.plugins.openDir()
    if (!ok) toast.error('打开插件目录失败')
  } catch (error) {
    toast.error('打开插件目录失败', { description: (error as Error).message })
  }
}

async function importLauncherFolder(): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.importFolder()
    if (res.ok) {
      toast.success(`已导入：${res.plugin?.name ?? ''}`)
      await loadLauncherPlugins(true)
    } else if (res.error !== '已取消') {
      toast.error('导入目录失败', { description: res.error })
    }
  } catch (error) {
    toast.error('导入目录失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function importLauncherZip(): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.importZip()
    if (res.ok) {
      toast.success(`已导入：${res.plugin?.name ?? ''}`)
      await loadLauncherPlugins(true)
    } else if (res.error !== '已取消') {
      toast.error('导入插件包失败', { description: res.error })
    }
  } catch (error) {
    toast.error('导入插件包失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function checkLauncherUpdates(): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.market.checkUpdates()
    const map: Record<string, FrondPluginMarketItem> = {}
    for (const item of res.items) map[item.id] = item
    launcherUpdates.value = map
    if (res.error) {
      toast.warning(res.items.length > 0 ? `发现 ${res.items.length} 个更新（远程索引获取失败）` : '检查更新失败', {
        description: res.error
      })
    } else if (res.items.length === 0) {
      toast.success('启动器插件均为最新版本')
    } else {
      toast.success(`发现 ${res.items.length} 个可更新插件`)
    }
    await loadLauncherPlugins(true)
  } catch (error) {
    toast.error('检查更新失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function updateLauncherPlugin(p: InstalledFrondPlugin): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.market.install(p.id)
    if (!res.ok) {
      toast.error('更新失败', { description: res.error })
      return
    }
    const next = { ...launcherUpdates.value }
    delete next[p.id]
    launcherUpdates.value = next
    await loadLauncherPlugins(true)
    toast.success(`已更新：${p.name}`)
  } catch (error) {
    toast.error('更新失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function uninstallLauncherPlugin(p: InstalledFrondPlugin): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.uninstall(p.id)
    if (!res.ok) {
      toast.error('卸载失败', { description: res.error })
      return
    }
    if (selectedId.value === p.id) {
      activePage.value = 'list'
      selectedId.value = null
    }
    await loadLauncherPlugins(true)
    toast.success(`已卸载：${p.name}`)
  } catch (error) {
    toast.error('卸载失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function registerLauncherDevDir(): Promise<void> {
  if (launcherBusy.value) return
  launcherBusy.value = true
  try {
    const res = await window.api.frond.plugins.dev.register()
    if (res.ok) {
      toast.success(`已登记开发插件：${res.pluginId}`)
      await loadLauncherPlugins(true)
    } else if (res.error !== '已取消') {
      toast.error('登记开发目录失败', { description: res.error })
    }
  } catch (error) {
    toast.error('登记开发目录失败', { description: (error as Error).message })
  } finally {
    launcherBusy.value = false
  }
}

async function reloadLauncherDevPlugin(p: InstalledFrondPlugin): Promise<void> {
  try {
    const res = await window.api.frond.plugins.dev.reload(p.id)
    if (res.ok) toast.success('已重载开发插件')
    else toast.error('重载失败', { description: res.error })
  } catch (error) {
    toast.error('重载失败', { description: (error as Error).message })
  }
}

function close(): void {
  emit('update:modelValue', false)
}

function onKeydown(e: KeyboardEvent): void {
  if (!props.modelValue) return
  if (e.key === 'Escape' && escScope && isEscTop(escScope)) {
    e.preventDefault()
    e.stopPropagation()
    close()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  void refresh()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  if (escScope) popEscScope(escScope)
  escScope = null
})

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      if (!escScope) escScope = pushEscScope()
      centerTab.value = 'leaf'
      launcherFilter.value = 'all'
      activePage.value = 'list'
      selectedId.value = null
      currentTab.value = 'overview'
      void refresh()
      // Eagle auto-focus="OPEN_PLUGIN_CENTER"：打开即聚焦搜索框
      void nextTick(() => searchRef.value?.focus())
    } else if (escScope) {
      popEscScope(escScope)
      escScope = null
    }
  }
)

async function refresh(): Promise<void> {
  await reload()
  try {
    builtinRaw.value = await window.api.plugins.listBuiltin()
  } catch {
    builtinRaw.value = []
  }
}

// ─────────────────────────────────────────────────────────────
// 操作：启停 / 安装内置 / 卸载 / 导入（语义与 P1 上一版一致）
// ─────────────────────────────────────────────────────────────

/** 启停直接切换（无确认，与原 USwitch 一致）；Eagle 无此语义（其为主菜单启停） */
async function toggleEnabled(row: RowItem): Promise<void> {
  try {
    await setEnabled(row.id, !row.enabled)
    toast.success(row.enabled ? '插件已禁用（扩展点即时卸载）' : '插件已启用')
  } catch (error) {
    toast.error('启停失败', { description: (error as Error).message })
  }
}

/** 正在安装中的插件 id（Eagle installingPluginMaps 的等价物；Leaf 无下载进度，只给态） */
const installingIds = reactive(new Set<string>())

/** 安装内置插件（列表与详情页共用；敏感动作过 requestConfirm） */
function installRow(row: RowItem): void {
  if (row.source === 'registry' && row.url) {
    void installFromUrl(row.url, row.sha256)
    return
  }
  dialogs.requestConfirm(
    '安装内置插件',
    `安装「${row.name}」到 userData/plugins/。\n\n权限：${describePluginPermissions(row.permissions)}`,
    '安装',
    async () => {
      installingIds.add(row.id)
      try {
        const res = await window.api.plugins.installBuiltin(row.id)
        if (!res.ok) {
          toast.error('安装失败', { description: res.error ?? '未知错误' })
          return
        }
        await refresh()
        toast.success('插件已安装')
      } catch (error) {
        toast.error('安装失败', { description: (error as Error).message })
      } finally {
        installingIds.delete(row.id)
      }
    }
  )
}

/** 卸载（danger；requestConfirm 确认；开发者目录插件不提供） */
function uninstallSelected(): void {
  const p = detail.value
  if (!p || !p.installed || p.source === 'dev') return
  dialogs.requestConfirm(
    '卸载插件',
    `将删除「${p.name}」的安装副本（userData/plugins/${p.id}）。\n\n内置插件之后可随时重新安装；开发者目录中的插件不受影响。`,
    '卸载',
    async () => {
      try {
        const res = await window.api.plugins.uninstall(p.id)
        if (!res.ok) {
          toast.error('卸载失败', { description: res.error })
          return
        }
        selectedId.value = null
        activePage.value = 'list'
        await refresh()
        toast.success('插件已卸载')
      } catch (error) {
        toast.error('卸载失败', { description: (error as Error).message })
      }
    }
  )
}

const importing = ref(false)

/** 两个入口共用：inspect → 权限/签名确认 → importPlugin（会再次核对 SHA256） */
async function inspectAndInstall(zipPath: string): Promise<void> {
  const inspected = await window.api.plugins.inspectPlugin(zipPath)
  if (!inspected.ok || !inspected.meta) {
    toast.error('导入失败', { description: inspected.error ?? '未知错误' })
    return
  }
  const meta = inspected.meta
  const trustLine =
    meta.signature === 'verified'
      ? `来源：已签名 · ${meta.publisher}（指纹 ${meta.fingerprint}${meta.publisherKnown ? '，已记录' : '，首次使用'}）`
      : '来源：未签名（无法验证发布者）'
  if (meta.signature !== 'verified' || !meta.publisherKnown) {
    const accepted = window.confirm(
      `${trustLine}\n\n该插件来源未经过本机信任记录，安装后仅以沙箱 iframe 运行。确认继续？`
    )
    if (!accepted) return
  }
  await new Promise<void>((resolveConfirm, rejectConfirm) => {
    dialogs.requestConfirm(
      '安装插件',
      `安装「${meta.name}」v${meta.version} 到 userData/plugins/。\n\n权限：${describePluginPermissions(meta.permissions)}\nSHA256：${meta.sha256}\n${trustLine}\n\n安装时会再次核对 SHA256；包内容变化将拒绝。`,
      '安装',
      async () => {
        try {
          const res = await window.api.plugins.importPlugin(zipPath, meta.sha256, true)
          if (!res.ok) {
            toast.error('导入失败', { description: res.error ?? '未知错误' })
            rejectConfirm(new Error(res.error ?? '导入失败'))
            return
          }
          await refresh()
          selectedId.value = res.id ?? null
          toast.success(`插件已导入：${res.id}`)
          resolveConfirm()
        } catch (error) {
          rejectConfirm(error as Error)
        }
      }
    )
  })
}

/** 导入 .leafplugin（Leaf 独有，Eagle 无此按钮）：两段式选文件 → inspect → 权限确认 → 落盘 */
async function pickAndImport(): Promise<void> {
  if (importing.value) return
  importing.value = true
  try {
    const zipPath = await window.api.plugins.pickPluginZip()
    if (!zipPath) return // 用户取消选择
    await inspectAndInstall(zipPath)
  } catch {
    /* 用户在确认弹窗点了取消——静默 */
  } finally {
    importing.value = false
  }
}

/** M-06：从 https 地址下载 .leafplugin，再走同一套 inspect/confirm/import */
async function installFromUrl(url: string, expectedSha256?: string): Promise<void> {
  if (importing.value) return
  importing.value = true
  try {
    const dl = await window.api.plugins.downloadPlugin(url, expectedSha256)
    if (!dl.ok || !dl.path) {
      toast.error('下载失败', { description: dl.error ?? '未知错误' })
      return
    }
    await inspectAndInstall(dl.path)
  } catch {
    /* 用户取消确认——静默 */
  } finally {
    importing.value = false
  }
}

/** 让用户粘一个 registry JSON 地址，拉回条目并入列表（安装仍逐条走 URL 流程） */
async function loadRegistry(): Promise<void> {
  const url = window.prompt('插件 registry 地址（JSON，https://…）')
  if (!url) return
  installingIds.add('__registry__')
  try {
    const res = await window.api.plugins.fetchRegistry(url)
    if (!res.ok) {
      toast.error('目录加载失败', { description: res.error ?? '未知错误' })
      return
    }
    registryRaw.value = res.entries ?? []
    toast.success(`已载入 ${registryRaw.value.length} 个在线插件`, {
      description: res.skipped ? `${res.skipped} 条非法/重复条目已跳过` : undefined
    })
  } catch (error) {
    toast.error('目录加载失败', { description: (error as Error).message })
  } finally {
    installingIds.delete('__registry__')
  }
}
</script>

<template>
  <Teleport to="body">
    <!-- overlay：bg-overlay + blur，点击空白关闭；面板内点击 @click.stop 不冒泡 -->
    <div v-if="modelValue" class="pc-overlay" @click.self="close">
      <!-- Eagle .modal.plugin-center：1080×800 圆角 10 面板，打开 scale .96→1（150ms） -->
      <div
        class="plugin-center plugin-center-modal"
        role="dialog"
        aria-modal="true"
        aria-label="插件中心"
        @click.stop
      >
        <!-- ═══════════ page.list：列表页 ═══════════ -->
        <div class="page list" :class="{ show: activePage === 'list' }">
          <div class="pc-container">
            <!-- 左栏 198px：标题 + 双 Tab + 搜索 + 分类 + 操作 -->
            <aside class="left-panel">
              <div class="title">插件中心</div>
              <div class="pc-scope-tabs" role="tablist" aria-label="插件类型">
                <button
                  type="button"
                  class="pc-scope-tab"
                  :class="{ active: centerTab === 'leaf' }"
                  role="tab"
                  :aria-selected="centerTab === 'leaf'"
                  @click="switchCenterTab('leaf')"
                >
                  素材插件
                </button>
                <button
                  type="button"
                  class="pc-scope-tab"
                  :class="{ active: centerTab === 'launcher' }"
                  role="tab"
                  :aria-selected="centerTab === 'launcher'"
                  @click="switchCenterTab('launcher')"
                >
                  启动器插件
                </button>
              </div>
              <div class="search-box">
                <AppIcon icon="ic_search" :size="16" class="search-glyph" />
                <NInput
                  ref="searchRef"
                  v-model:value="query"
                  :placeholder="centerTab === 'launcher' ? '搜索启动器插件...' : '搜索插件...'"
                />
              </div>
              <nav v-if="centerTab === 'leaf'" class="plugin-category-list">
                <div
                  v-for="c in CATEGORIES"
                  :key="c.slug"
                  class="plugin-category"
                  :class="[`category-${c.slug}`, { active: activeCategory.slug === c.slug }]"
                  @click="selectCategory(c.slug)"
                >
                  <div class="icon"><AppIcon :icon="c.icon" :size="16" /></div>
                  <div class="name">{{ c.name }}</div>
                  <div class="badge">{{ categoryCounts[c.slug] ?? 0 }}</div>
                </div>
              </nav>
              <nav v-else class="plugin-category-list" aria-label="启动器插件筛选">
                <div
                  v-for="f in LAUNCHER_FILTERS"
                  :key="f.key"
                  class="plugin-category"
                  :class="{ active: launcherFilter === f.key }"
                  @click="launcherFilter = f.key"
                >
                  <div class="icon"><AppIcon icon="ic-plugin-type-others" :size="16" /></div>
                  <div class="name">{{ f.name }}</div>
                  <div class="badge">{{ launcherFilterCounts[f.key] }}</div>
                </div>
                <p
                  v-if="launcherInvalid.length > 0"
                  class="launcher-invalid-note"
                  :title="launcherInvalid.map((x) => `${x.dir}：${x.reason}`).join('\n')"
                >
                  {{ launcherInvalid.length }} 个清单异常已跳过
                </p>
              </nav>
              <template v-if="centerTab === 'leaf'">
                <NButton
                  class="pc-btn grey import-btn"
                  :disabled="importing || installingIds.has('__registry__')"
                  @click="loadRegistry"
                >
                  在线目录…
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :disabled="importing"
                  @click="pickAndImport"
                >
                  导入 .leafplugin…
                </NButton>
              </template>
              <template v-else>
                <NButton
                  class="pc-btn grey import-btn"
                  :disabled="launcherLoading || launcherBusy"
                  @click="openLauncherDir"
                >
                  打开插件目录
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :loading="launcherBusy"
                  @click="importLauncherFolder"
                >
                  导入目录…
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :loading="launcherBusy"
                  @click="importLauncherZip"
                >
                  导入 zip…
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :loading="launcherBusy"
                  @click="checkLauncherUpdates"
                >
                  检查更新
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :loading="launcherBusy"
                  @click="registerLauncherDevDir"
                >
                  登记开发目录…
                </NButton>
                <NButton
                  class="pc-btn grey import-btn"
                  :loading="launcherLoading"
                  @click="loadLauncherPlugins(true)"
                >
                  刷新清单
                </NButton>
              </template>
            </aside>

            <!-- 右栏：header 48 + 空态 / 插件列表 -->
            <section class="right-panel">
              <header class="panel-header">
                <div class="panel-title">
                  {{
                    centerTab === 'leaf'
                      ? activeCategory.name
                      : launcherFilter === 'all'
                        ? '启动器插件'
                        : `启动器插件 · ${launcherFilterName}`
                  }}
                </div>
                <NButton class="close" aria-label="关闭" @click="close">
                  <AppIcon icon="ic-modal-close" :size="24" />
                </NButton>
              </header>

              <template v-if="centerTab === 'leaf'">
                <!-- 空态（Eagle empty-state：搜索无结果 / 无需更新 / 重新加载） -->
                <div v-if="resultList.length === 0" class="empty-state">
                  <template v-if="query.trim()">
                    <div class="icon">
                      <img v-if="isDark" class="illu" :src="illuSearchEmptyDark" alt="" />
                      <img v-else class="illu" :src="illuSearchEmptyLight" alt="" />
                    </div>
                    <div class="title">无结果</div>
                    <p>请尝试其他关键词。</p>
                  </template>
                  <template v-else-if="activeCategory.slug === 'update'">
                    <div class="icon">
                      <img v-if="isDark" class="illu" :src="illuSearchEmptyDark" alt="" />
                      <img v-else class="illu" :src="illuSearchEmptyLight" alt="" />
                    </div>
                    <div class="title">无需更新</div>
                    <p>没有需要更新的插件</p>
                  </template>
                  <template v-else>
                    <NButton class="pc-btn grey" @click="void refresh()"> 重新加载 </NButton>
                  </template>
                </div>

                <!-- 插件列表（Eagle .plugin-list > .plugin） -->
                <div v-else class="plugin-list">
                  <div
                    v-for="row in resultList"
                    :key="row.id"
                    class="plugin"
                    @click="openDetail(row)"
                  >
                    <div class="logo">
                      <AppIcon :icon="catIconOf(row.category)" :size="20" class="logo-glyph" />
                      <!-- 右下 14px 状态圆点：已安装=绿、禁用=灰（去饱和） -->
                      <div v-if="row.installed" class="status" :class="{ off: !row.enabled }">
                        <img :src="statusInstalledDot" alt="" />
                      </div>
                    </div>
                    <div class="info">
                      <div class="info-main">
                        <div class="name">
                          {{ row.name }}
                          <span class="version">{{ row.version }}</span>
                        </div>
                        <div class="desc">{{ row.description || '该插件没有提供描述。' }}</div>
                      </div>
                      <div class="more">
                        <!-- 状态机：正在安装 → 安装（主色） ⇄ 已安装/禁用中（灰，点击启停） -->
                        <NButton v-if="installingIds.has(row.id)" class="pc-btn grey" disabled>
                          正在安装
                        </NButton>
                        <NButton
                          v-else-if="!row.installed"
                          class="pc-btn primary"
                          @click.stop="installRow(row)"
                        >
                          <AppIcon icon="ic-plugin-list-download" :size="16" />
                          安装
                        </NButton>
                        <NButton
                          v-else-if="row.enabled"
                          class="pc-btn grey"
                          @click.stop="toggleEnabled(row)"
                        >
                          已安装
                        </NButton>
                        <NButton v-else class="pc-btn grey" @click.stop="toggleEnabled(row)">
                          禁用中
                        </NButton>
                      </div>
                    </div>
                  </div>
                </div>
              </template>

              <template v-else>
                <div v-if="launcherLoading && launcherPlugins.length === 0" class="empty-state">
                  <p>读取启动器插件…</p>
                </div>
                <div v-else-if="launcherRows.length === 0" class="empty-state">
                  <template v-if="query.trim()">
                    <div class="icon">
                      <img v-if="isDark" class="illu" :src="illuSearchEmptyDark" alt="" />
                      <img v-else class="illu" :src="illuSearchEmptyLight" alt="" />
                    </div>
                    <div class="title">无结果</div>
                    <p>请尝试其他关键词。</p>
                  </template>
                  <template v-else>
                    <div class="title">
                      {{ launcherPlugins.length === 0 ? '未发现启动器插件' : '没有符合条件的插件' }}
                    </div>
                    <p v-if="launcherPlugins.length === 0">
                      插件目录：{{ launcherRootDir || '用户数据目录/launcher-plugins' }}
                    </p>
                    <NButton
                      class="pc-btn grey"
                      :loading="launcherLoading"
                      @click="loadLauncherPlugins(true)"
                    >
                      重新加载
                    </NButton>
                  </template>
                </div>
                <div v-else class="plugin-list">
                  <div
                    v-for="p in launcherRows"
                    :key="p.id"
                    class="plugin launcher-plugin"
                    @click="openLauncherDetail(p)"
                  >
                    <div class="logo">
                      <AppIcon icon="ic-plugin-type-others" :size="20" class="logo-glyph" />
                      <div class="status" :class="{ off: !p.enabled }">
                        <img :src="statusInstalledDot" alt="" />
                      </div>
                    </div>
                    <div class="info">
                      <div class="info-main">
                        <div class="name">
                          {{ p.name }}
                          <span class="version">{{ p.version }}</span>
                        </div>
                        <div class="desc">
                          {{ p.commands.length }} 个命令 · {{ p.description || p.id }}
                        </div>
                      </div>
                      <div class="more">
                        <NButton
                          class="pc-btn primary"
                          :disabled="!p.enabled"
                          @click.stop="openLauncherPlugin(p)"
                        >
                          打开
                        </NButton>
                        <NButton class="pc-btn grey" @click.stop="toggleLauncherEnabled(p)">
                          {{ p.enabled ? '已启用' : '已停用' }}
                        </NButton>
                      </div>
                    </div>
                  </div>
                </div>
              </template>
            </section>
          </div>
        </div>

        <!-- ═══════════ page.detail：详情页 ═══════════ -->
        <div class="page detail" :class="{ show: activePage === 'detail' }">
          <div class="pc-container">
            <!-- 左栏 280px：plugin-card 居中 + props 属性表 -->
            <aside class="left-panel detail-left-panel">
              <template v-if="centerTab === 'leaf'">
                <div v-if="detail" class="plugin-detail-info">
                  <div class="plugin-card">
                    <div class="logo">
                      <AppIcon :icon="catIconOf(detail.category)" :size="32" class="logo-glyph" />
                    </div>
                    <div class="name">{{ detail.name }}</div>
                    <div class="desc">{{ detail.description || '该插件没有提供描述。' }}</div>
                    <div class="card-actions">
                      <NButton
                        v-if="installingIds.has(detail.id)"
                        class="pc-btn grey block"
                        disabled
                      >
                        正在安装...
                      </NButton>
                      <NButton
                        v-else-if="!detail.installed"
                        class="pc-btn primary block"
                        @click="installRow(detail)"
                      >
                        <AppIcon icon="ic-plugin-list-download" :size="16" />
                        安装
                      </NButton>
                      <NButton
                        v-else-if="detail.enabled"
                        class="pc-btn grey block"
                        @click="toggleEnabled(detail)"
                      >
                        已安装
                      </NButton>
                      <NButton v-else class="pc-btn grey block" @click="toggleEnabled(detail)">
                        禁用中
                      </NButton>
                      <NButton
                        v-if="detail.installed && detail.source !== 'dev'"
                        class="pc-btn danger block"
                        @click="uninstallSelected"
                      >
                        卸载
                      </NButton>
                    </div>
                    <p v-if="detail.installed && detail.source === 'dev'" class="dev-hint">
                      开发者目录插件请在设置中管理（卸载会删除你的工作目录）
                    </p>
                  </div>
                  <!-- props 属性表（Eagle .plugin-props 两列：图标+标签 ｜ 值） -->
                  <div class="plugin-props">
                    <div class="props">
                      <div class="prop">
                        <div class="icon">
                          <AppIcon icon="ic-plugin-prop-developer" :size="16" />
                        </div>
                        开发者
                      </div>
                      <div class="prop">
                        <div class="icon"><AppIcon icon="ic-plugin-prop-version" :size="16" /></div>
                        版本
                      </div>
                      <div class="prop">
                        <div class="icon">
                          <AppIcon :icon="catIconOf(detail.category)" :size="16" />
                        </div>
                        分类
                      </div>
                      <div class="prop">
                        <div class="icon">
                          <AppIcon icon="context-menu/ic-privacy" :size="16" />
                        </div>
                        权限
                      </div>
                      <div class="prop">
                        <div class="icon"><AppIcon icon="ic-plugin-local" :size="16" /></div>
                        入口
                      </div>
                    </div>
                    <div class="values">
                      <div class="value">{{ SOURCE_LABEL[detail.source] }}</div>
                      <div class="value mono">{{ detail.version }}</div>
                      <div class="value">
                        {{ PLUGIN_CATEGORY_LABELS[detail.category] ?? detail.category }}
                      </div>
                      <div class="value" :title="describePluginPermissions(detail.permissions)">
                        {{ describePluginPermissions(detail.permissions) }}
                      </div>
                      <div class="value mono" :title="detail.entry">{{ detail.entry }}</div>
                    </div>
                  </div>
                </div>
              </template>
              <div v-else-if="launcherDetail" class="plugin-detail-info">
                <div class="plugin-card">
                  <div class="logo">
                    <AppIcon icon="ic-plugin-type-others" :size="32" class="logo-glyph" />
                  </div>
                  <div class="name">{{ launcherDetail.name }}</div>
                  <div class="desc">{{ launcherDetail.description || '该插件没有提供描述。' }}</div>
                  <div class="card-actions">
                    <NButton
                      class="pc-btn primary block"
                      :disabled="!launcherDetail.enabled"
                      @click="openLauncherPlugin(launcherDetail)"
                    >
                      打开插件
                    </NButton>
                    <NButton
                      class="pc-btn grey block"
                      @click="toggleLauncherEnabled(launcherDetail)"
                    >
                      {{ launcherDetail.enabled ? '已启用' : '已停用' }}
                    </NButton>
                    <NButton
                      v-if="launcherUpdates[launcherDetail.id]"
                      class="pc-btn primary block"
                      :loading="launcherBusy"
                      @click="updateLauncherPlugin(launcherDetail)"
                    >
                      更新到 {{ launcherUpdates[launcherDetail.id]?.version }}
                    </NButton>
                    <NButton
                      v-if="launcherDetail.installMeta?.origin === 'dev'"
                      class="pc-btn grey block"
                      @click="reloadLauncherDevPlugin(launcherDetail)"
                    >
                      重载开发插件
                    </NButton>
                    <NButton
                      v-if="launcherDetail.installMeta?.origin !== 'builtin'"
                      class="pc-btn grey block"
                      :loading="launcherBusy"
                      @click="uninstallLauncherPlugin(launcherDetail)"
                    >
                      卸载
                    </NButton>
                  </div>
                  <p class="dev-hint">
                    {{
                      launcherDetail.installMeta?.origin === 'dev'
                        ? '开发插件原地加载，目录变化自动重载。'
                        : launcherDetail.installMeta?.origin === 'local'
                          ? '本地导入插件，安装于用户数据目录 launcher-plugins。'
                          : launcherDetail.installMeta?.origin === 'market'
                            ? '市场安装插件，安装于用户数据目录 launcher-plugins。'
                            : '启动器内置插件随应用分发（resources/frond-plugins），首次启动安装到用户目录 launcher-plugins，在独立沙箱窗口中运行。'
                    }}
                  </p>
                </div>
                <div class="plugin-props">
                  <div class="props">
                    <div class="prop">
                      <div class="icon"><AppIcon icon="ic-plugin-prop-developer" :size="16" /></div>
                      开发者
                    </div>
                    <div class="prop">
                      <div class="icon"><AppIcon icon="ic-plugin-prop-version" :size="16" /></div>
                      版本
                    </div>
                    <div class="prop">
                      <div class="icon"><AppIcon icon="ic-plugin-type-others" :size="16" /></div>
                      分类
                    </div>
                    <div class="prop">
                      <div class="icon">
                        <AppIcon icon="context-menu/ic-privacy" :size="16" />
                      </div>
                      权限
                    </div>
                    <div class="prop">
                      <div class="icon"><AppIcon icon="ic-plugin-local" :size="16" /></div>
                      入口
                    </div>
                  </div>
                  <div class="values">
                    <div class="value">{{ launcherDetail.author || 'Frond' }}</div>
                    <div class="value mono">{{ launcherDetail.version }}</div>
                    <div class="value">启动器插件</div>
                    <div
                      class="value"
                      :title="describeLauncherPermissions(launcherDetail.permissions)"
                    >
                      {{ describeLauncherPermissions(launcherDetail.permissions) }}
                    </div>
                    <div class="value mono" :title="launcherDetail.main">
                      {{ launcherDetail.main }}
                    </div>
                  </div>
                </div>
              </div>
            </aside>

            <!-- 右栏：back + segmented-tabs + close，tabs-container 介绍/版本记录 -->
            <section class="right-panel">
              <header class="panel-header detail-panel-header">
                <NButton class="back" aria-label="返回列表" @click="backToList">
                  <AppIcon icon="ic-plugin-panel-back" :size="20" />
                </NButton>
                <div ref="tabsRef" class="segmented-tabs">
                  <div class="tab-indicator" :class="{ dark: isDark }" :style="tabIndicator" />
                  <div
                    class="tab"
                    :class="{ active: currentTab === 'overview' }"
                    @click="switchTab('overview')"
                  >
                    插件介绍
                  </div>
                  <div
                    class="tab"
                    :class="{ active: currentTab === 'logs' }"
                    @click="switchTab('logs')"
                  >
                    {{ centerTab === 'launcher' ? '命令清单' : '版本记录' }}
                  </div>
                </div>
                <NButton class="close" aria-label="关闭" @click="close">
                  <AppIcon icon="ic-modal-close" :size="24" />
                </NButton>
              </header>

              <div v-show="currentTab === 'overview'" class="tabs-container">
                <div v-if="centerTab === 'leaf'" class="plugin-intro">
                  <p>{{ detail?.description || '该插件没有提供描述。' }}</p>
                  <p>插件运行在隔离沙箱中，仅可读取注入的素材数据。</p>
                </div>
                <div v-else-if="launcherDetail" class="plugin-intro">
                  <p>{{ launcherDetail.description || '该插件没有提供描述。' }}</p>
                  <p>
                    启动器插件运行在独立沙箱窗口中，仅可调用 plugin.json 中声明的权限；
                    可在「命令清单」中按命令单独打开。
                  </p>
                </div>
              </div>

              <div v-show="currentTab === 'logs'" class="tabs-container">
                <div v-if="centerTab === 'leaf'" class="logs">
                  <!-- Leaf manifest 无 changelog 字段：有数据时按 .log 结构渲染，当前显示占位 -->
                  <p v-if="detail" class="logs-empty">该插件未提供版本记录。</p>
                </div>
                <div v-else-if="launcherDetail" class="logs">
                  <p v-if="launcherDetail.commands.length === 0" class="logs-empty">
                    该插件没有声明命令。
                  </p>
                  <div
                    v-for="c in launcherDetail.commands"
                    :key="c.code"
                    class="launcher-command-row"
                  >
                    <div class="launcher-command-main">
                      <div class="launcher-command-title">
                        {{ c.title }}
                        <span class="launcher-command-code">{{ c.code }}</span>
                      </div>
                      <div class="launcher-command-desc">
                        {{ c.description || '（无说明）' }} ·
                        {{ c.mode === 'action' ? '动作' : '视图' }}
                      </div>
                    </div>
                    <NButton
                      size="small"
                      :disabled="!launcherDetail.enabled"
                      @click="openLauncherPlugin(launcherDetail, c.code)"
                    >
                      打开
                    </NButton>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="./plugin-center-modal.css"></style>
