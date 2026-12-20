<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Snippet } from '@shared/frond/wire/data'
import type { InstalledFrondPlugin } from '@shared/frond/wire/plugins'
import { LAUNCHER_PAGES, type LauncherPageDef } from '@shared/frond/launcherPages'
import {
  LAUNCHER_MODULE_COMMANDS,
  launcherPageKey,
  moduleCommandKey
} from '@shared/frond/launcherCommands'
import { buildPluginCommandEntries, type PluginCommandEntry } from '@shared/frond/pluginCommands'
import { computeUsageBoosts, rankLauncherItems } from '@shared/frond/launcherRanking'
import type { CommandAliasMap, UsageStat } from '@shared/frond/wire/launcher'
import LauncherInlinePage from './LauncherInlinePage.vue'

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
  run: () => void
}

interface Row {
  key: string
  kind: 'command' | 'snippet' | 'plugin'
  title: string
  subtitle: string
  badge: string
  run: () => void | Promise<void>
}

const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const activeIndex = ref(0)
const searched = ref<Array<{ id: string; name: string; language: string }>>([])
const launcherPlugins = ref<InstalledFrondPlugin[]>([])
const aliases = ref<CommandAliasMap>({})
const usageBoosts = ref<Record<string, number>>({})
const recent = ref<Snippet[]>([])
const copiedTip = ref('')
const activePage = ref<LauncherPageDef | null>(null)
const browsingRecent = ref(false)
let searchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | undefined
let hideTimer: ReturnType<typeof setTimeout> | undefined

const commandMode = computed(() => query.value.trim().startsWith('>'))

/** 模块 + 内联页统一候选（别名/使用加权与插件一致） */
const commandEntries = computed<SearchEntry[]>(() => [
  ...LAUNCHER_MODULE_COMMANDS.map((c) => ({
    key: moduleCommandKey(c.id),
    title: c.label,
    subtitle: c.hint,
    badge: '模块',
    text: `${c.label} ${c.hint} ${c.id} ${c.route ?? ''}`,
    run: () => openCommand(c)
  })),
  ...LAUNCHER_PAGES.map((p) => ({
    key: launcherPageKey(p.id),
    title: p.title,
    subtitle: p.hint,
    badge: p.phase === 'ready' ? '启动器页' : '规划中',
    text: `${p.title} ${p.hint} ${p.id}`,
    run: () => openInlinePage(p)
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
    run: entry.run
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
    run: () => openPluginEntry(e)
  }))
}

const rows = computed<Row[]>(() => {
  if (activePage.value) return []
  const q = query.value.trim()
  if (!q) {
    return recent.value.map((s) => ({
      key: `recent:${s.id}`,
      kind: 'snippet' as const,
      title: s.name,
      subtitle: s.contents[0]?.label ?? '片段',
      badge: s.isFavorites ? '收藏' : '最近',
      run: () => copySnippet(s.id)
    }))
  }
  if (commandMode.value) {
    const term = q.slice(1).trim()
    return [...rankCommandRows(term), ...rankPluginRows(term)]
  }
  const snippetRows: Row[] = searched.value.map((s) => ({
    key: `snip:${s.id}`,
    kind: 'snippet' as const,
    title: s.name,
    subtitle: s.language,
    badge: '片段',
    run: () => copySnippet(s.id)
  }))
  return [...snippetRows, ...rankCommandRows(q, 4), ...rankPluginRows(q, 6)]
})

const expanded = computed(
  () => Boolean(activePage.value) || query.value.trim().length > 0 || browsingRecent.value
)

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

function openRouteFromPage(route: string): void {
  void window.api.frond.launcher.openRoute(route)
  activePage.value = null
  query.value = ''
  void window.api.frond.launcher.hide()
}

watch(query, (value) => {
  activeIndex.value = 0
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
    const res = await window.api.frond.plugins.list()
    launcherPlugins.value = res.plugins
  } catch {
    launcherPlugins.value = []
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
  if (!row.key.startsWith('recent:')) {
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
    void window.api.frond.launcher.openRoute('/snippets')
  }
}

function onKeydown(e: KeyboardEvent): void {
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
    if (!expanded.value && recent.value.length > 0) {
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
  focusInput()
  unsubs.push(
    window.api.frond.launcher.onVisibility((visible) => {
      if (!visible) return
      if (hideTimer) clearTimeout(hideTimer)
      copiedTip.value = ''
      activePage.value = null
      browsingRecent.value = false
      query.value = ''
      activeIndex.value = 0
      void window.api.frond.launcher.setExpanded(false)
      void loadRecent()
      void loadPlugins()
      void loadUsageAndAliases()
      focusInput()
    })
  )
  unsubs.push(window.api.frond.snippets.onChanged(() => void loadRecent()))
})
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  if (hideTimer) clearTimeout(hideTimer)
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
          {{ rows.length }} 项 · ↑↓ 选择 · Enter 确认
        </span>
        <span v-else class="shrink-0 text-2xs text-fg-muted">
          最近 {{ recent.length }} 个片段 · ↓ 浏览 · Esc 收起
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
        :page="activePage"
        @close="closeInlinePage"
        @open-route="openRouteFromPage"
      />
      <div v-else-if="rows.length > 0">
        <div v-if="!query.trim()" class="px-3 pb-1 pt-1.5 text-2xs text-fg-muted">
          最近片段 · 点击即复制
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
              row.kind === 'snippet'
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
              ? '没有匹配的模块或插件命令'
              : `没有找到匹配「${query.trim()}」的片段或插件命令`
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
