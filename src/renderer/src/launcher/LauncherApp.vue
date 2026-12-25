<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Snippet } from '@shared/frond/wire/data'
import type { InstalledFrondPlugin } from '@shared/frond/wire/plugins'
import type { PluginSearchItemStored } from '@shared/frond/pluginProtocol'
import {
  LAUNCHER_PAGES,
  LAUNCHER_PAGE_LABELS,
  type LauncherPageDef
} from '@shared/frond/launcherPages'
import {
  LAUNCHER_MODULE_COMMANDS,
  launcherPageKey,
  moduleCommandKey
} from '@shared/frond/launcherCommands'
import { buildPluginCommandEntries, type PluginCommandEntry } from '@shared/frond/pluginCommands'
import {
  scriptCommandKey,
  scriptCommandSearchText,
  type ScriptCommandSummary
} from '@shared/frond/scriptCommands'
import { appEntryKey, appSearchText, type AppEntry } from '@shared/frond/applications'
import {
  getSystemCommandMeta,
  systemCommandKey,
  systemCommandSearchText
} from '@shared/frond/systemCommands'
import { computeUsageBoosts, rankLauncherItems } from '@shared/frond/launcherRanking'
import type { CommandAliasMap, UsageStat } from '@shared/frond/wire/launcher'
import type { McpToolCommand } from '@shared/frond/mcp'
import type { McpCallResult } from '@shared/frond/wire/mcp'
import {
  cleanMcpArgValues,
  mcpCommandKey,
  mcpToolArgSummary,
  mcpToolSearchText,
  mcpToolSubtitle,
  missingRequiredMcpArgs
} from '@shared/frond/mcpCommands'
import LauncherInlinePage from './LauncherInlinePage.vue'
import LauncherActionPanel from './LauncherActionPanel.vue'
import LauncherDetailPanel from './LauncherDetailPanel.vue'
import LauncherMcpToolPanel from './LauncherMcpToolPanel.vue'

interface RowMeta {
  label: string
  value: string
}

interface RowAction {
  id: string
  label: string
  hint?: string
  run: () => void | Promise<void>
}

interface CommandItem {
  id: string
  label: string
  hint: string
  route?: string
  action?: 'copyLatestShot'
}

interface SearchEntry {
  key: string
  title: string
  subtitle: string
  badge: string
  text: string
  run: () => void | Promise<void>
  meta: RowMeta[]
}

interface Row {
  key: string
  kind:
    | 'command'
    | 'snippet'
    | 'plugin'
    | 'history'
    | 'mcp'
    | 'script'
    | 'pluginSearch'
    | 'app'
    | 'systemCmd'
  title: string
  subtitle: string
  badge: string
  run: () => void | Promise<void>
  meta?: RowMeta[]
  loadDetail?: () => Promise<RowMeta[]>
}

const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const activeIndex = ref(0)
const searched = ref<Array<{ id: string; name: string; language: string }>>([])
const launcherPlugins = ref<InstalledFrondPlugin[]>([])
const pluginSearchItems = ref<PluginSearchItemStored[]>([])
const scriptCommands = ref<ScriptCommandSummary[]>([])
const applications = ref<AppEntry[]>([])
const systemCommandIds = ref<string[]>([])
const aliases = ref<CommandAliasMap>({})
const usageBoosts = ref<Record<string, number>>({})
const recent = ref<Snippet[]>([])
const recentSearches = ref<string[]>([])
const copiedTip = ref('')
const activePage = ref<LauncherPageDef | null>(null)
const browsingRecent = ref(false)
const actionRow = ref<Row | null>(null)
const actionIndex = ref(0)
const detailRow = ref<Row | null>(null)
const detailMeta = ref<RowMeta[]>([])
const detailLoading = ref(false)
const mcpCommands = ref<McpToolCommand[]>([])
const mcpTool = ref<McpToolCommand | null>(null)
const mcpValues = ref<Record<string, string>>({})
const mcpError = ref('')
const mcpLoading = ref(false)
const mcpResult = ref<McpCallResult | null>(null)
let detailSeq = 0
let searchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | undefined
let hideTimer: ReturnType<typeof setTimeout> | undefined
let tipTimer: ReturnType<typeof setTimeout> | undefined

const commandMode = computed(() => query.value.trim().startsWith('>'))

/** 模块 + 内联页统一候选（别名/使用加权与插件一致） */
const commandEntries = computed<SearchEntry[]>(() => [
  ...LAUNCHER_MODULE_COMMANDS.map((c) => ({
    key: moduleCommandKey(c.id),
    title: c.label,
    subtitle: c.hint,
    badge: '模块',
    text: `${c.label} ${c.hint} ${c.id} ${c.route ?? ''}`,
    run: () => openCommand(c),
    meta: [
      { label: '类型', value: '模块命令' },
      { label: '命令标识', value: moduleCommandKey(c.id) },
      { label: '去向', value: c.route ?? (c.action ? `内置动作：${c.action}` : '聚焦主窗口') },
      { label: '说明', value: c.hint }
    ]
  })),
  ...LAUNCHER_PAGES.map((p) => ({
    key: launcherPageKey(p.id),
    title: p.title,
    subtitle: p.hint,
    badge: p.phase === 'ready' ? '启动器页' : '规划中',
    text: `${p.title} ${p.hint} ${p.id}`,
    run: () => openInlinePage(p),
    meta: [
      { label: '类型', value: '启动器内联页' },
      { label: '命令标识', value: launcherPageKey(p.id) },
      { label: '阶段', value: LAUNCHER_PAGE_LABELS[p.phase] },
      { label: '说明', value: p.hint }
    ]
  }))
])

/** 已启用启动器插件的命令表（清单 commands 直接进根搜索，停用即消失） */
const pluginEntries = computed<PluginCommandEntry[]>(() =>
  buildPluginCommandEntries(launcherPlugins.value)
)

function toRow(entry: SearchEntry): Row {
  return {
    key: entry.key,
    kind: 'command',
    title: entry.title,
    subtitle: entry.subtitle,
    badge: entry.badge,
    run: entry.run,
    meta: entry.meta
  }
}

function rankCommandRows(term: string, limit?: number): Row[] {
  if (!term.trim()) return []
  const ranked = rankLauncherItems(term, commandEntries.value, {
    text: (e) => e.text,
    aliases: (e) => aliases.value[e.key] ?? [],
    usageKey: (e) => e.key,
    boosts: usageBoosts.value
  }).map(toRow)
  return typeof limit === 'number' ? ranked.slice(0, limit) : ranked
}

function rankPluginRows(term: string, limit = 8): Row[] {
  if (!term.trim()) return []
  const entries = rankLauncherItems(term, pluginEntries.value, {
    text: (e) => `${e.title} ${e.pluginName} ${e.code ?? ''} ${e.description}`,
    aliases: (e) => aliases.value[`plugin:${e.key}`] ?? [],
    usageKey: (e) => `plugin:${e.key}`,
    boosts: usageBoosts.value
  })
  return entries.slice(0, limit).map((e) => ({
    key: `plugin:${e.key}`,
    kind: 'plugin' as const,
    title: e.title,
    subtitle: e.description ? `${e.pluginName} · ${e.description}` : e.pluginName,
    badge: '插件',
    run: () => openPluginEntry(e),
    meta: [
      { label: '类型', value: '启动器插件命令' },
      { label: '插件', value: e.pluginName },
      { label: '插件 ID', value: e.pluginId },
      { label: '命令', value: e.code ?? '打开插件' },
      { label: '说明', value: e.description || '（无描述）' },
      { label: '命令标识', value: `plugin:${e.key}` }
    ]
  }))
}

/** 插件提交的可搜索条目（manifest searchable:true）：普通根搜索命中 */
function rankPluginSearchRows(term: string, limit = 4): Row[] {
  if (!term.trim() || pluginSearchItems.value.length === 0) return []
  const entries = pluginSearchItems.value.map((item, index) => ({
    key: `plugin-search:${item.pluginId}:${index}`,
    item
  }))
  const ranked = rankLauncherItems(term, entries, {
    text: (e) =>
      `${e.item.title} ${e.item.subtitle ?? ''} ${(e.item.keywords ?? []).join(' ')} ${e.item.pluginName}`,
    aliases: () => [],
    usageKey: (e) => e.key,
    boosts: usageBoosts.value
  })
  return ranked.slice(0, limit).map(({ key, item }) => ({
    key,
    kind: 'pluginSearch' as const,
    title: item.title,
    subtitle: item.subtitle ? `${item.pluginName} · ${item.subtitle}` : item.pluginName,
    badge: item.badge || '插件',
    run: () => runPluginSearchItem(item),
    meta: [
      { label: '类型', value: '插件搜索条目' },
      { label: '插件', value: item.pluginName },
      { label: '插件 ID', value: item.pluginId },
      { label: '动作', value: item.action.label },
      ...(item.action.payload ? [{ label: '内容', value: item.action.payload.slice(0, 200) }] : []),
      ...(item.keywords?.length ? [{ label: '关键词', value: item.keywords.join('、') }] : [])
    ]
  }))
}

async function runPluginSearchItem(item: PluginSearchItemStored): Promise<void> {
  const action = item.action
  if (action.type === 'copy') {
    if (typeof action.payload === 'string') await copyPlain(action.payload, '已复制')
    return
  }
  if (action.type === 'open') {
    if (typeof action.payload === 'string' && /^(https?:|mailto:)/i.test(action.payload)) {
      await window.api.frond.launcher.openExternal(action.payload)
      query.value = ''
      void window.api.frond.launcher.hide()
    }
    return
  }
  try {
    const ctx = await window.api.frond.plugins.open(item.pluginId, null)
    if (!ctx) {
      copiedTip.value = '打开插件失败'
      return
    }
    query.value = ''
    void window.api.frond.launcher.hide()
  } catch {
    copiedTip.value = '打开插件失败'
  }
}

/** 脚本命令目录：userData/scripts 下的 .sh/.ps1 直接进根搜索 */
function rankScriptRows(term: string, limit = 4): Row[] {
  if (!term.trim()) return []
  const ranked = rankLauncherItems(
    term,
    scriptCommands.value.map((s) => ({ key: scriptCommandKey(s.id), s })),
    {
      text: (e) => scriptCommandSearchText(e.s),
      aliases: (e) => aliases.value[e.key] ?? [],
      usageKey: (e) => e.key,
      boosts: usageBoosts.value
    }
  )
  return ranked.slice(0, limit).map(({ key, s }) => ({
    key,
    kind: 'script' as const,
    title: s.name,
    subtitle: s.description ? `脚本 · ${s.description}` : '脚本命令',
    badge: '脚本',
    run: () => runScriptEntry(s),
    meta: [
      { label: '类型', value: '脚本命令' },
      { label: '脚本文件', value: s.id },
      { label: '说明', value: s.description || '（无描述）' },
      { label: '命令标识', value: key }
    ]
  }))
}

/** 已安装应用（ApplicationsService 缓存列表）：根搜索直接可启动 */
function rankApplicationRows(term: string, limit = 6): Row[] {
  if (!term.trim() || applications.value.length === 0) return []
  const entries = applications.value.map((preset) => ({ key: appEntryKey(preset), preset }))
  const ranked = rankLauncherItems(term, entries, {
    text: (e) => appSearchText(e.preset),
    aliases: (e) => aliases.value[e.key] ?? [],
    usageKey: (e) => e.key,
    boosts: usageBoosts.value
  })
  return ranked.slice(0, limit).map(({ key, preset }) => ({
    key,
    kind: 'app' as const,
    title: preset.name,
    subtitle: `应用程序 · ${preset.path}`,
    badge: '应用',
    run: () => runApplicationEntry(preset),
    meta: [
      { label: '类型', value: '应用程序' },
      { label: '名称', value: preset.name },
      { label: '路径', value: preset.path },
      { label: '命令标识', value: key }
    ]
  }))
}

/** 系统命令（锁屏/音量/媒体控制等）：主进程按平台上报可用 id */
function rankSystemCommandRows(term: string, limit = 4): Row[] {
  if (!term.trim() || systemCommandIds.value.length === 0) return []
  const entries = systemCommandIds.value.flatMap((id) => {
    const meta = getSystemCommandMeta(id)
    return meta ? [{ key: systemCommandKey(id), meta }] : []
  })
  const ranked = rankLauncherItems(term, entries, {
    text: (e) => systemCommandSearchText(e.meta),
    aliases: (e) => aliases.value[e.key] ?? [],
    usageKey: (e) => e.key,
    boosts: usageBoosts.value
  })
  return ranked.slice(0, limit).map(({ key, meta }) => ({
    key,
    kind: 'systemCmd' as const,
    title: meta.title,
    subtitle: meta.subtitle,
    badge: '系统',
    run: () => runSystemCommandEntry(meta.id, meta.title),
    meta: [
      { label: '类型', value: '系统命令' },
      { label: '命令标识', value: key },
      { label: '说明', value: meta.subtitle }
    ]
  }))
}

async function runApplicationEntry(entry: AppEntry): Promise<void> {
  try {
    const res = await window.api.frond.applications.launch(entry.path)
    if (!res.ok) {
      copiedTip.value = `启动失败：${res.error ?? '未知错误'}`
      return
    }
    query.value = ''
    browsingRecent.value = false
    void window.api.frond.launcher.setExpanded(false)
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => void window.api.frond.launcher.hide(), 250)
  } catch {
    copiedTip.value = '启动应用失败'
  }
}

async function runSystemCommandEntry(id: string, title: string): Promise<void> {
  try {
    const res = await window.api.frond.systemCommands.run(id)
    if (!res.ok) {
      copiedTip.value = `执行失败：${res.error ?? '未知错误'}`
      return
    }
    copiedTip.value = `已执行：${title}`
    query.value = ''
    browsingRecent.value = false
    void window.api.frond.launcher.setExpanded(false)
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
      copiedTip.value = ''
      void window.api.frond.launcher.hide()
    }, 900)
  } catch {
    copiedTip.value = '执行系统命令失败'
  }
}

function makeSnippetRow(
  id: string,
  name: string,
  language: string,
  badge: string,
  key: string
): Row {
  const meta: RowMeta[] = [
    { label: '类型', value: '代码片段' },
    { label: '标识', value: key },
    { label: '语言', value: language || '纯文本' }
  ]
  return {
    key,
    kind: 'snippet',
    title: name,
    subtitle: language || '片段',
    badge,
    meta,
    run: () => copySnippet(id),
    loadDetail: async () => {
      try {
        const full = await window.api.frond.snippets.get(id)
        if (!full) return meta
        const preview = full.contents[0]?.value?.replace(/\s+/g, ' ').slice(0, 200) ?? '（无内容）'
        return [
          { label: '类型', value: '代码片段' },
          { label: '标识', value: key },
          { label: '语言', value: full.contents[0]?.language || language || '纯文本' },
          { label: '内容块', value: `${full.contents.length} 个` },
          { label: '收藏', value: full.isFavorites ? '是' : '否' },
          { label: '预览', value: preview }
        ]
      } catch {
        return meta
      }
    }
  }
}

function rankMcpRows(term: string, limit = 4): Row[] {
  if (!term.trim()) return []
  const entries = mcpCommands.value.map((cmd) => ({ key: mcpCommandKey(cmd), cmd }))
  const ranked = rankLauncherItems(term, entries, {
    text: (e) => mcpToolSearchText(e.cmd),
    aliases: (e) => aliases.value[e.key] ?? [],
    usageKey: (e) => e.key,
    boosts: usageBoosts.value
  })
  return ranked.slice(0, limit).map(({ key, cmd }) => ({
    key,
    kind: 'mcp' as const,
    title: cmd.tool,
    subtitle: mcpToolSubtitle(cmd),
    badge: 'MCP',
    run: () => openMcpTool(cmd),
    meta: [
      { label: '类型', value: 'MCP 工具' },
      { label: '服务器', value: `${cmd.serverLabel}（${cmd.serverId}）` },
      { label: '工具名', value: cmd.tool },
      { label: '参数', value: mcpToolArgSummary(cmd) },
      ...(cmd.droppedArgs > 0
        ? [{ label: '不支持参数', value: `${cmd.droppedArgs} 个非标量参数（按未传处理）` }]
        : []),
      {
        label: '审批策略',
        value:
          cmd.policy === 'ask'
            ? '执行前需系统确认（展示服务器、工具与参数 JSON）'
            : '按当前策略直接执行'
      },
      { label: '说明', value: cmd.description || '（无描述）' },
      { label: '命令标识', value: key }
    ]
  }))
}

/** ASCII 前缀命中的 MCP 工具优先置顶，避免被中文拼音模糊命中淹没 */
function mergeMcpRows(base: Row[], term: string, limit: number): Row[] {
  const all = rankMcpRows(term, 8)
  const q = term.trim().toLowerCase()
  const promoted = /^[a-z0-9_.-]{2,}$/i.test(q)
    ? all.filter((r) => r.title.toLowerCase().startsWith(q)).slice(0, 4)
    : []
  const promotedKeys = new Set(promoted.map((r) => r.key))
  const rest = all.filter((r) => !promotedKeys.has(r.key)).slice(0, limit)
  return [...promoted, ...base, ...rest]
}

const rows = computed<Row[]>(() => {
  if (activePage.value) return []
  const q = query.value.trim()
  if (!q) {
    const snippetRows = recent.value.map((s) =>
      makeSnippetRow(
        s.id,
        s.name,
        s.contents[0]?.label ?? '',
        s.isFavorites ? '收藏' : '最近',
        `recent:${s.id}`
      )
    )
    const historyRows: Row[] = recentSearches.value.slice(0, 5).map((term) => ({
      key: `history:${term}`,
      kind: 'history',
      title: term,
      subtitle: '最近搜索',
      badge: '历史',
      meta: [
        { label: '类型', value: '最近搜索' },
        { label: '搜索词', value: term }
      ],
      run: () => {
        query.value = term
      }
    }))
    return [...snippetRows, ...historyRows]
  }
  if (commandMode.value) {
    const term = q.slice(1).trim()
    return mergeMcpRows(
      [
        ...rankCommandRows(term),
        ...rankSystemCommandRows(term, 4),
        ...rankPluginRows(term),
        ...rankScriptRows(term, 4)
      ],
      term,
      6
    )
  }
  const snippetRows: Row[] = searched.value.map((s) =>
    makeSnippetRow(s.id, s.name, s.language, '片段', `snip:${s.id}`)
  )
  return mergeMcpRows(
    [
      ...snippetRows,
      ...rankCommandRows(q, 4),
      ...rankApplicationRows(q, 6),
      ...rankSystemCommandRows(q, 4),
      ...rankPluginRows(q, 6),
      ...rankPluginSearchRows(q, 4),
      ...rankScriptRows(q, 4)
    ],
    q,
    4
  )
})

const expanded = computed(
  () =>
    Boolean(activePage.value) ||
    Boolean(actionRow.value) ||
    Boolean(detailRow.value) ||
    Boolean(mcpTool.value) ||
    query.value.trim().length > 0 ||
    browsingRecent.value
)

const actionItems = computed<RowAction[]>(() => {
  const row = actionRow.value
  if (!row) return []
  const primaryLabel =
    row.kind === 'snippet'
      ? '复制片段'
      : row.kind === 'history'
        ? '填入搜索框'
        : row.kind === 'plugin'
          ? '打开插件'
          : row.kind === 'mcp'
            ? '填写参数并执行'
            : row.kind === 'script'
              ? '运行脚本'
              : row.kind === 'app'
                ? '打开应用'
                : row.kind === 'systemCmd'
                  ? '执行系统命令'
                  : row.kind === 'pluginSearch'
                    ? '执行插件条目'
                    : row.badge === '启动器页' || row.badge === '规划中'
                      ? '打开内联页'
                      : '执行命令'
  return [
    { id: 'run', label: primaryLabel, hint: '↵', run: () => executeRow(row) },
    { id: 'detail', label: '查看详情', hint: 'Shift+↵', run: () => openDetail(row) },
    { id: 'copy-title', label: '复制标题', run: () => copyPlain(row.title, '已复制标题') },
    { id: 'copy-key', label: '复制标识', run: () => copyPlain(row.key, '已复制标识') }
  ]
})

function openActionPanel(row: Row): void {
  detailRow.value = null
  actionRow.value = row
  actionIndex.value = 0
}

function closeActionPanel(): void {
  actionRow.value = null
  focusInput()
}

function runAction(action: RowAction): void {
  actionRow.value = null
  void action.run()
}

async function openDetail(row: Row): Promise<void> {
  actionRow.value = null
  detailRow.value = row
  detailMeta.value = row.meta ?? []
  detailLoading.value = Boolean(row.loadDetail)
  const seq = ++detailSeq
  if (!row.loadDetail) return
  try {
    const loaded = await row.loadDetail()
    if (seq === detailSeq && detailRow.value === row) detailMeta.value = loaded
  } finally {
    if (seq === detailSeq && detailRow.value === row) detailLoading.value = false
  }
}

function closeDetail(): void {
  detailSeq++
  detailRow.value = null
  detailLoading.value = false
  focusInput()
}

function runDetail(): void {
  const row = detailRow.value
  if (!row) return
  closeDetail()
  executeRow(row)
}

async function copyPlain(text: string, tip: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    copiedTip.value = tip
    if (tipTimer) clearTimeout(tipTimer)
    tipTimer = setTimeout(() => {
      copiedTip.value = ''
    }, 1400)
  } catch {
    copiedTip.value = '复制失败，请重试'
  }
}

function rememberCurrentQuery(): void {
  const raw = query.value.trim()
  const term = raw.startsWith('>') ? raw.slice(1).trim() : raw
  if (!term) return
  void window.api.frond.searchHistory
    .add(term)
    .then(loadSearchHistory)
    .catch(() => undefined)
}

async function loadSearchHistory(): Promise<void> {
  try {
    recentSearches.value = await window.api.frond.searchHistory.get()
  } catch {
    recentSearches.value = []
  }
}

function closeInlinePage(): void {
  activePage.value = null
  query.value = ''
  void window.api.frond.launcher.setExpanded(false)
  focusInput()
}

function openInlinePage(p: LauncherPageDef): void {
  activePage.value = p
  query.value = ''
  void window.api.frond.launcher.setExpanded(true)
}

function openPageFromInline(id: string): void {
  const target = LAUNCHER_PAGES.find((p) => p.id === id)
  if (target) openInlinePage(target)
}

async function openRouteFromPage(route: string): Promise<void> {
  const ok = await window.api.frond.launcher.openRoute(route).catch(() => false)
  if (!ok) return
  activePage.value = null
  query.value = ''
  void window.api.frond.launcher.hide()
}

watch(query, (value) => {
  activeIndex.value = 0
  actionRow.value = null
  if (detailRow.value) closeDetail()
  if (mcpTool.value) resetMcpTool()
  if (searchTimer) clearTimeout(searchTimer)
  const q = value.trim()
  if (q) browsingRecent.value = false
  if (!q || q.startsWith('>')) {
    searched.value = []
    void window.api.frond.launcher.setExpanded(expanded.value)
    return
  }
  void window.api.frond.launcher.setExpanded(true)
  searchTimer = setTimeout(() => {
    void runSearch(q)
  }, 90)
})

watch(commandMode, (next) => {
  if (next && searchTimer) clearTimeout(searchTimer)
  searched.value = []
  activeIndex.value = 0
})

watch(
  () => rows.value.length,
  () => {
    if (activeIndex.value >= rows.value.length) activeIndex.value = 0
  }
)

watch(
  () => actionItems.value.length,
  (len) => {
    if (actionIndex.value >= len) actionIndex.value = 0
  }
)

async function runSearch(q: string): Promise<void> {
  const seq = ++searchSeq
  try {
    const res = await window.api.frond.snippets.quickSearch(q, 8)
    if (seq === searchSeq) searched.value = res
  } catch {
    if (seq === searchSeq) searched.value = []
  }
}

async function loadRecent(): Promise<void> {
  try {
    const page = await window.api.frond.snippets.page(undefined, 5, 0)
    recent.value = page.items
  } catch {
    recent.value = []
  }
}

async function loadPlugins(): Promise<void> {
  try {
    const [res, items] = await Promise.all([
      window.api.frond.plugins.list(),
      window.api.frond.plugins.searchItems.list().catch(() => [])
    ])
    launcherPlugins.value = res.plugins
    pluginSearchItems.value = items
  } catch {
    launcherPlugins.value = []
    pluginSearchItems.value = []
  }
}

async function loadMcpCommands(): Promise<void> {
  try {
    mcpCommands.value = await window.api.frond.mcp.toolCommands()
  } catch {
    mcpCommands.value = []
  }
}

async function loadScripts(): Promise<void> {
  try {
    scriptCommands.value = await window.api.frond.scripts.list()
  } catch {
    scriptCommands.value = []
  }
}

async function loadApplications(): Promise<void> {
  try {
    applications.value = await window.api.frond.applications.list()
  } catch {
    applications.value = []
  }
}

async function loadSystemCommands(): Promise<void> {
  try {
    systemCommandIds.value = await window.api.frond.systemCommands.ids()
  } catch {
    systemCommandIds.value = []
  }
}

async function runScriptEntry(script: ScriptCommandSummary): Promise<void> {
  try {
    const res = await window.api.frond.scripts.run(script.id)
    if (!res.ok) {
      copiedTip.value = `脚本执行失败：${res.error ?? '未知错误'}`
      return
    }
    copiedTip.value = `已运行脚本：${script.name}`
    query.value = ''
    browsingRecent.value = false
    void window.api.frond.launcher.setExpanded(false)
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
      copiedTip.value = ''
      void window.api.frond.launcher.hide()
    }, 900)
  } catch {
    copiedTip.value = '脚本执行失败'
  }
}

function resetMcpTool(): void {
  mcpTool.value = null
  mcpValues.value = {}
  mcpError.value = ''
  mcpLoading.value = false
  mcpResult.value = null
}

function openMcpTool(cmd: McpToolCommand): void {
  actionRow.value = null
  detailRow.value = null
  mcpTool.value = cmd
  mcpValues.value = Object.fromEntries(cmd.args.map((arg) => [arg.name, '']))
  mcpError.value = ''
  mcpResult.value = null
  mcpLoading.value = false
  if (cmd.args.length === 0) void submitMcpTool()
}

function closeMcpTool(): void {
  resetMcpTool()
  focusInput()
}

function setMcpValue(name: string, value: string): void {
  mcpValues.value = { ...mcpValues.value, [name]: value }
  if (mcpError.value) mcpError.value = ''
}

async function submitMcpTool(): Promise<void> {
  const tool = mcpTool.value
  if (!tool || mcpLoading.value) return
  const missing = missingRequiredMcpArgs(tool, mcpValues.value)
  if (missing.length > 0) {
    mcpError.value = `请填写必填参数：${missing.join('、')}`
    return
  }
  mcpError.value = ''
  mcpLoading.value = true
  mcpResult.value = null
  try {
    const res = await window.api.frond.mcp.runTool(
      tool.serverId,
      tool.tool,
      cleanMcpArgValues(tool, mcpValues.value)
    )
    if (mcpTool.value === tool) mcpResult.value = res
  } catch (error) {
    if (mcpTool.value === tool) {
      mcpError.value = `执行失败：${error instanceof Error ? error.message : String(error)}`
    }
  } finally {
    if (mcpTool.value === tool) mcpLoading.value = false
  }
}

async function loadUsageAndAliases(): Promise<void> {
  try {
    const [aliasMap, stats] = await Promise.all([
      window.api.frond.aliases.getAll(),
      window.api.frond.usage.stats()
    ])
    aliases.value = aliasMap
    usageBoosts.value = computeUsageBoosts(stats as Record<string, UsageStat>)
  } catch {
    /* 别名/使用记录读取失败不阻断搜索 */
  }
}

async function refreshUsage(): Promise<void> {
  try {
    const stats = await window.api.frond.usage.stats()
    usageBoosts.value = computeUsageBoosts(stats as Record<string, UsageStat>)
  } catch {
    /* ignore */
  }
}

function executeRow(row: Row): void {
  if (query.value.trim()) rememberCurrentQuery()
  actionRow.value = null
  detailRow.value = null
  if (!row.key.startsWith('recent:') && row.kind !== 'history') {
    void window.api.frond.usage
      .record(row.key)
      .then(() => refreshUsage())
      .catch(() => undefined)
  }
  void row.run()
}

async function openPluginEntry(entry: PluginCommandEntry): Promise<void> {
  try {
    const ctx = await window.api.frond.plugins.open(entry.pluginId, entry.code ?? undefined)
    if (!ctx) {
      copiedTip.value = '打开插件失败'
      return
    }
    query.value = ''
    void window.api.frond.launcher.hide()
  } catch {
    copiedTip.value = '打开插件失败'
  }
}

async function openCommand(c: CommandItem): Promise<void> {
  if (c.action === 'copyLatestShot') {
    try {
      const res = await window.api.frond.shots.copyLatest()
      if (!res.ok) {
        copiedTip.value = res.error ?? '复制最近截图失败'
        return
      }
      copiedTip.value = `已复制：${res.fileName ?? '最近截图'}（可直接粘贴）`
      query.value = ''
      browsingRecent.value = false
      void window.api.frond.launcher.setExpanded(false)
      if (hideTimer) clearTimeout(hideTimer)
      hideTimer = setTimeout(() => {
        copiedTip.value = ''
        void window.api.frond.launcher.hide()
      }, 900)
    } catch {
      copiedTip.value = '复制最近截图失败'
    }
    return
  }
  if (c.route) {
    void window.api.frond.launcher.openRoute(c.route)
  } else {
    void window.api.frond.launcher.focusMain()
  }
}

async function copySnippet(id: string): Promise<void> {
  try {
    const full = await window.api.frond.snippets.get(id)
    const content = full?.contents[0]
    if (!full || !content) return
    if (content.contentType === 'rich' && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([content.value], { type: 'text/html' }),
          'text/plain': new Blob([content.value.replace(/<[^>]+>/g, '')], { type: 'text/plain' })
        })
      ])
    } else {
      await navigator.clipboard.writeText(content.value)
    }
    copiedTip.value = `已复制：${full.name}`
    query.value = ''
    browsingRecent.value = false
    void window.api.frond.launcher.setExpanded(false)
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
      copiedTip.value = ''
      void window.api.frond.launcher.hide()
    }, 650)
  } catch {
    copiedTip.value = '复制失败，请重试'
  }
}

function submit(): void {
  const row = rows.value[activeIndex.value]
  if (row) {
    executeRow(row)
    return
  }
  if (query.value.trim() && !commandMode.value) {
    // 无匹配片段时给一个明确出口：去素材库/主窗口继续搜索
    rememberCurrentQuery()
    void window.api.frond.launcher.openRoute('/snippets')
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return
  if (detailRow.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeDetail()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      runDetail()
    }
    return
  }
  if (actionRow.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeActionPanel()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const len = actionItems.value.length
      if (len > 0) actionIndex.value = (actionIndex.value + 1) % len
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const len = actionItems.value.length
      if (len > 0) actionIndex.value = (actionIndex.value - 1 + len) % len
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const act = actionItems.value[actionIndex.value]
      if (act) runAction(act)
      return
    }
    if (e.key === 'Backspace' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      actionRow.value = null
      return
    }
    return
  }
  if (mcpTool.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeMcpTool()
      return
    }
    if (e.key === 'Backspace' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      resetMcpTool()
      return
    }
    return
  }
  if (e.key === 'Tab') {
    const row = rows.value[activeIndex.value]
    if (row) {
      e.preventDefault()
      openActionPanel(row)
    }
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (activePage.value) {
      closeInlinePage()
      return
    }
    if (browsingRecent.value) {
      browsingRecent.value = false
      void window.api.frond.launcher.setExpanded(false)
      return
    }
    if (query.value) {
      query.value = ''
      void window.api.frond.launcher.setExpanded(false)
    } else {
      void window.api.frond.launcher.hide()
    }
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!expanded.value && (recent.value.length > 0 || recentSearches.value.length > 0)) {
      browsingRecent.value = true
      activeIndex.value = 0
      void window.api.frond.launcher.setExpanded(true)
      return
    }
    if (rows.value.length > 0) activeIndex.value = (activeIndex.value + 1) % rows.value.length
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (rows.value.length > 0)
      activeIndex.value = (activeIndex.value - 1 + rows.value.length) % rows.value.length
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    if (e.shiftKey) {
      const row = rows.value[activeIndex.value]
      if (row) {
        void openDetail(row)
        return
      }
    }
    submit()
  }
}

function focusInput(): void {
  void nextTick(() => {
    inputEl.value?.focus()
    inputEl.value?.select()
  })
}

const unsubs: Array<() => void> = []
onMounted(() => {
  void loadRecent()
  void loadPlugins()
  void loadUsageAndAliases()
  void loadSearchHistory()
  void loadMcpCommands()
  void loadScripts()
  void loadApplications()
  void loadSystemCommands()
  focusInput()
  unsubs.push(
    window.api.frond.launcher.onVisibility((visible) => {
      if (!visible) return
      if (hideTimer) clearTimeout(hideTimer)
      copiedTip.value = ''
      activePage.value = null
      browsingRecent.value = false
      actionRow.value = null
      detailSeq++
      detailRow.value = null
      detailLoading.value = false
      resetMcpTool()
      query.value = ''
      activeIndex.value = 0
      void window.api.frond.launcher.setExpanded(false)
      void loadRecent()
      void loadPlugins()
      void loadUsageAndAliases()
      void loadSearchHistory()
      void loadMcpCommands()
      void loadScripts()
      void loadApplications()
      void loadSystemCommands()
      focusInput()
    })
  )
  unsubs.push(window.api.frond.snippets.onChanged(() => void loadRecent()))
})
onBeforeUnmount(() => {
  detailSeq++
  if (searchTimer) clearTimeout(searchTimer)
  if (hideTimer) clearTimeout(hideTimer)
  if (tipTimer) clearTimeout(tipTimer)
  for (const off of unsubs) off()
})
</script>

<template>
  <div class="flex h-screen w-screen flex-col overflow-hidden px-2 pt-1">
    <!-- 胶囊输入栏 -->
    <div
      class="launcher-capsule flex h-14 shrink-0 items-center gap-2.5 rounded-2xl border px-3.5"
      @mousedown.left.prevent="focusInput"
    >
      <span
        class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-600"
      >
        <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </span>
      <input
        ref="inputEl"
        v-model="query"
        class="launcher-input min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-muted"
        :placeholder="commandMode ? '输入模块名或别名…' : '搜索片段、命令与插件… 输入 > 筛选命令'"
        spellcheck="false"
        autocomplete="off"
        @keydown="onKeydown"
      />
      <span v-if="copiedTip" class="shrink-0 text-xs font-medium text-emerald-600">{{
        copiedTip
      }}</span>
      <template v-else>
        <span v-if="query.trim()" class="shrink-0 text-2xs text-fg-muted">
          {{ rows.length }} 项 · ↑↓ 选择 · Tab 动作 · Enter 确认
        </span>
        <span v-else class="shrink-0 text-2xs text-fg-muted">
          最近 {{ recent.length }} 个片段 / {{ recentSearches.length }} 条搜索 · ↓ 浏览 · Esc 收起
        </span>
      </template>
    </div>

    <!-- 结果面板 -->
    <div
      v-if="expanded"
      class="launcher-panel mt-1.5 min-h-0 flex-1 overflow-y-auto rounded-2xl border p-1.5"
    >
      <LauncherInlinePage
        v-if="activePage"
        :key="activePage.id"
        :page="activePage"
        @close="closeInlinePage"
        @open-route="openRouteFromPage"
        @open-page="openPageFromInline"
      />
      <template v-else>
        <LauncherDetailPanel
          v-if="detailRow"
          :badge="detailRow.badge"
          :title="detailRow.title"
          :subtitle="detailRow.subtitle"
          :meta="detailMeta"
          :loading="detailLoading"
          @close="closeDetail"
          @run="runDetail"
        />
        <LauncherMcpToolPanel
          v-else-if="mcpTool"
          :tool="mcpTool"
          :values="mcpValues"
          :error="mcpError"
          :loading="mcpLoading"
          :result="mcpResult"
          @update:value="setMcpValue"
          @submit="submitMcpTool"
          @close="closeMcpTool"
        />
        <template v-else>
          <LauncherActionPanel
            v-if="actionRow"
            :title="actionRow.title"
            :actions="actionItems"
            :action-index="actionIndex"
            @update:action-index="actionIndex = $event"
            @close="closeActionPanel"
            @run="runAction"
          />
          <div v-if="rows.length > 0">
            <div v-if="!query.trim()" class="px-3 pb-1 pt-1.5 text-2xs text-fg-muted">
              最近片段与搜索 · 点击即复制 / 重新搜索
            </div>
            <button
              v-for="(row, index) in rows"
              :key="row.key"
              class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors"
              :class="index === activeIndex ? 'bg-brand-500/15' : 'hover:bg-surface-hover'"
              @mouseenter="activeIndex = index"
              @click="executeRow(row)"
            >
              <span
                class="shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium"
                :class="
                  row.kind === 'snippet' || row.kind === 'history'
                    ? 'bg-surface-2 text-fg-secondary'
                    : 'bg-brand-500/15 text-brand-600'
                "
              >
                {{ row.badge }}
              </span>
              <span class="min-w-0 flex-1 truncate text-sm font-medium text-fg-primary">{{
                row.title
              }}</span>
              <span class="max-w-[42%] shrink-0 truncate text-xs text-fg-muted">{{
                row.subtitle
              }}</span>
            </button>
          </div>
          <div v-else class="px-4 py-8 text-center">
            <p class="text-sm text-fg-secondary">
              {{
                commandMode
                  ? '没有匹配的模块、插件或脚本命令'
                  : `没有找到匹配「${query.trim()}」的片段、应用、系统命令或插件`
              }}
            </p>
            <p class="mt-1 text-xs text-fg-muted">
              {{
                commandMode
                  ? '试试 > 代码片段 / > 设置 / > 番茄钟'
                  : '按 Enter 打开代码片段管理页，或换个关键词'
              }}
            </p>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.launcher-capsule,
.launcher-panel {
  background: var(--surface-3);
  border-color: var(--border-default);
  box-shadow:
    0 12px 36px rgba(0, 0, 0, 0.22),
    0 1px 0 rgba(255, 255, 255, 0.06) inset;
  backdrop-filter: blur(24px) saturate(1.5);
}
.launcher-input {
  color: var(--text-primary);
}
</style>
