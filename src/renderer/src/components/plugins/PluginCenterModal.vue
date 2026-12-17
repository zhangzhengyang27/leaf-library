<script setup lang="ts">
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

import { CATEGORIES, catIconOf, slugOf } from './pluginCenterModel'
import type { CategorySlug, RowItem, RegistryRow } from './pluginCenterModel'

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
            <!-- 左栏 198px：标题 + 搜索 + 分类 + 导入（Leaf 独有） -->
            <aside class="left-panel">
              <div class="title">插件中心</div>
              <div class="search-box">
                <AppIcon icon="ic_search" :size="16" class="search-glyph" />
                <input ref="searchRef" v-model="query" type="text" placeholder="搜索插件..." />
              </div>
              <nav class="plugin-category-list">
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
              <button
                type="button"
                class="pc-btn grey import-btn"
                :disabled="importing || installingIds.has('__registry__')"
                @click="loadRegistry"
              >
                在线目录…
              </button>
              <button
                type="button"
                class="pc-btn grey import-btn"
                :disabled="importing"
                @click="pickAndImport"
              >
                导入 .leafplugin…
              </button>
            </aside>

            <!-- 右栏：header 48 + 空态 / 插件列表 -->
            <section class="right-panel">
              <header class="panel-header">
                <div class="panel-title">{{ activeCategory.name }}</div>
                <button type="button" class="close" aria-label="关闭" @click="close">
                  <AppIcon icon="ic-modal-close" :size="24" />
                </button>
              </header>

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
                  <button type="button" class="pc-btn grey" @click="void refresh()">
                    重新加载
                  </button>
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
                      <button
                        v-if="installingIds.has(row.id)"
                        type="button"
                        class="pc-btn grey"
                        disabled
                      >
                        正在安装
                      </button>
                      <button
                        v-else-if="!row.installed"
                        type="button"
                        class="pc-btn primary"
                        @click.stop="installRow(row)"
                      >
                        <AppIcon icon="ic-plugin-list-download" :size="16" />
                        安装
                      </button>
                      <button
                        v-else-if="row.enabled"
                        type="button"
                        class="pc-btn grey"
                        @click.stop="toggleEnabled(row)"
                      >
                        已安装
                      </button>
                      <button
                        v-else
                        type="button"
                        class="pc-btn grey"
                        @click.stop="toggleEnabled(row)"
                      >
                        禁用中
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <!-- ═══════════ page.detail：详情页 ═══════════ -->
        <div class="page detail" :class="{ show: activePage === 'detail' }">
          <div class="pc-container">
            <!-- 左栏 280px：plugin-card 居中 + props 属性表 -->
            <aside class="left-panel detail-left-panel">
              <div v-if="detail" class="plugin-detail-info">
                <div class="plugin-card">
                  <div class="logo">
                    <AppIcon :icon="catIconOf(detail.category)" :size="32" class="logo-glyph" />
                  </div>
                  <div class="name">{{ detail.name }}</div>
                  <div class="desc">{{ detail.description || '该插件没有提供描述。' }}</div>
                  <div class="card-actions">
                    <button
                      v-if="installingIds.has(detail.id)"
                      type="button"
                      class="pc-btn grey block"
                      disabled
                    >
                      正在安装...
                    </button>
                    <button
                      v-else-if="!detail.installed"
                      type="button"
                      class="pc-btn primary block"
                      @click="installRow(detail)"
                    >
                      <AppIcon icon="ic-plugin-list-download" :size="16" />
                      安装
                    </button>
                    <button
                      v-else-if="detail.enabled"
                      type="button"
                      class="pc-btn grey block"
                      @click="toggleEnabled(detail)"
                    >
                      已安装
                    </button>
                    <button
                      v-else
                      type="button"
                      class="pc-btn grey block"
                      @click="toggleEnabled(detail)"
                    >
                      禁用中
                    </button>
                    <button
                      v-if="detail.installed && detail.source !== 'dev'"
                      type="button"
                      class="pc-btn danger block"
                      @click="uninstallSelected"
                    >
                      卸载
                    </button>
                  </div>
                  <p v-if="detail.installed && detail.source === 'dev'" class="dev-hint">
                    开发者目录插件请在设置中管理（卸载会删除你的工作目录）
                  </p>
                </div>
                <!-- props 属性表（Eagle .plugin-props 两列：图标+标签 ｜ 值） -->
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
            </aside>

            <!-- 右栏：back + segmented-tabs + close，tabs-container 介绍/版本记录 -->
            <section class="right-panel">
              <header class="panel-header detail-panel-header">
                <button type="button" class="back" aria-label="返回列表" @click="backToList">
                  <AppIcon icon="ic-plugin-panel-back" :size="20" />
                </button>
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
                    版本记录
                  </div>
                </div>
                <button type="button" class="close" aria-label="关闭" @click="close">
                  <AppIcon icon="ic-modal-close" :size="24" />
                </button>
              </header>

              <div v-show="currentTab === 'overview'" class="tabs-container">
                <div class="plugin-intro">
                  <p>{{ detail?.description || '该插件没有提供描述。' }}</p>
                  <p>插件运行在隔离沙箱中，仅可读取注入的素材数据。</p>
                </div>
              </div>

              <div v-show="currentTab === 'logs'" class="tabs-container">
                <div class="logs">
                  <!-- Leaf manifest 无 changelog 字段：有数据时按 .log 结构渲染，当前显示占位 -->
                  <p v-if="detail" class="logs-empty">该插件未提供版本记录。</p>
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
