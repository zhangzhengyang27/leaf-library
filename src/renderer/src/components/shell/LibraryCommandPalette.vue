<script setup lang="ts">
import { NButton, NInput } from 'naive-ui'
/**
 * LibraryCommandPalette · 全局唯一命令面板（D-011 审查修复）
 *
 * 合并原 shell CommandPalette（⌘K 监听/聚焦模式）与原 photos 本地面板
 * （库内视图跳转/随机/新建命令）：AppShell 挂载，全路由可用。
 * 显隐状态走 useLibraryCommandPalette 单例（TitleBar 🔍 同源）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@components/AppIcon.vue'
import { useLibraryCommandPalette } from '../../composables/useLibraryCommandPalette'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { usePhotoActions } from '@views/photos/composables/usePhotoActions'
import { useToast } from '@composables/useToast'
import { useRunInLibrary } from '@composables/useRunInLibrary'
import { TOOLS } from '@views/tools/toolCatalog'
import { isEscTop, popEscScope, pushEscScope } from '@renderer/utils/escStack'
import { describeNlCommand, parseNlCommand, type NlCommand } from '@shared/nlCommand'

const router = useRouter()
const palette = useLibraryCommandPalette()
const tabs = useLibraryTabs()
const actions = usePhotoActions()
const toast = useToast()
const runInLib = useRunInLibrary()
let escScope: symbol | null = null

const query = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const activeIdx = ref(0)
const searchHistory = ref<string[]>([])

function refreshSearchHistory(): void {
  const historyApi = window.api?.frond?.searchHistory
  if (!historyApi) return
  void historyApi
    .get()
    .then((list) => {
      searchHistory.value = list
    })
    .catch(() => {
      searchHistory.value = []
    })
}

/** 搜索历史 + 写入（fire-and-forget，不阻塞跳转） */
function recordSearch(term: string): void {
  const q = term.trim()
  if (!q) return
  const historyApi = window.api?.frond?.searchHistory
  if (!historyApi) return
  void historyApi
    .add(q)
    .then((list) => {
      searchHistory.value = list
    })
    .catch(() => {
      /* 忽略历史记录失败 */
    })
}

function runSearch(term: string): void {
  recordSearch(term)
  goView('all', '全部')
  window.setTimeout(
    () => window.dispatchEvent(new CustomEvent('leaf:search-text', { detail: term })),
    30
  )
}

interface Cmd {
  id: string
  title: string
  hint?: string
  run: () => void
}

const commands = computed<Cmd[]>(() => {
  const list: Cmd[] = [
    { id: 'view-all', title: '跳转到：全部', run: () => goView('all', '全部') },
    { id: 'view-untagged', title: '跳转到：未加标签', run: () => goView('untagged', '未加标签') },
    { id: 'view-unsorted', title: '跳转到：未分类', run: () => goView('unsorted', '未分类') },
    { id: 'view-recent', title: '跳转到：最近添加', run: () => goView('recent', '最近添加') },
    { id: 'view-recents', title: '跳转到：最近查看', run: () => goView('recents', '最近查看') },
    { id: 'view-favorites', title: '跳转到：收藏', run: () => goView('favorites', '收藏') },
    { id: 'view-map', title: '跳转到：地图', run: () => goView('map', '地图') },
    { id: 'view-trash', title: '跳转到：回收站', run: () => goView('trash', '回收站') },
    {
      id: 'toggle-shuffle',
      title: '切换：随机模式',
      run: () => {
        const t = tabs.active
        t.shuffle = !t.shuffle
        tabs.persist()
        toast.info(t.shuffle ? '已开启随机模式' : '已关闭随机模式')
      }
    },
    {
      id: 'import-files',
      title: '导入：文件…',
      hint: '⇧⌘O',
      run: () => runInLib(() => void actions.handleImportFiles())
    },
    {
      id: 'import-folder',
      title: '导入：文件夹…',
      hint: '⌘O',
      run: () => runInLib(() => void actions.handleImportFolder())
    },
    {
      id: 'layout-grid',
      title: '布局：方格',
      hint: '⌘\\ 循环',
      run: () => setLayout('grid')
    },
    {
      id: 'layout-waterfall',
      title: '布局：瀑布流',
      run: () => setLayout('waterfall')
    },
    {
      id: 'layout-list',
      title: '布局：列表',
      run: () => setLayout('list')
    },
    {
      id: 'layout-auto',
      title: '布局：自适应',
      run: () => setLayout('auto')
    },
    {
      id: 'new-folder',
      title: '新建：文件夹',
      hint: '弹窗',
      run: () => runInLib(() => actions.openFolderModal())
    },
    {
      id: 'new-smart',
      title: '新建：智能文件夹',
      hint: '弹窗',
      run: () => runInLib(() => actions.openSmartAlbumModal(null))
    },
    {
      id: 'new-bookmark',
      title: '新建：书签',
      hint: '弹窗',
      run: () => runInLib(() => (actions.bookmarkModalOpen.value = true))
    },
    {
      id: 'mini-browser',
      title: '工具：迷你浏览器',
      hint: '独立窗口',
      run: () => {
        void window.api.miniBrowser.open()
      }
    },
    {
      id: 'export-selected',
      title: '导出：选中素材…',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:export-selected'))
    },
    {
      id: 'rate-selected-5',
      title: '评分：选中素材 5 星',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 5 }))
    },
    {
      id: 'rate-selected-4',
      title: '评分：选中素材 4 星',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 4 }))
    },
    {
      id: 'rate-selected-3',
      title: '评分：选中素材 3 星',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 3 }))
    },
    {
      id: 'rate-selected-2',
      title: '评分：选中素材 2 星',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 2 }))
    },
    {
      id: 'rate-selected-1',
      title: '评分：选中素材 1 星',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 1 }))
    },
    {
      id: 'favorite-selected',
      title: '收藏：切换选中素材',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:toggle-favorite-selected'))
    },
    {
      id: 'tag-selected',
      title: '标签：给选中素材添加…',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-tag'))
    },
    {
      id: 'ai-summary-selected',
      title: 'AI：批量摘要与标签…',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:ai-batch-summary'))
    },
    {
      id: 'rate-selected-clear',
      title: '评分：清除选中评分',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:batch-rating', { detail: 0 }))
    },
    {
      id: 'move-selected',
      title: '批量：移到文件夹…',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:move-selected'))
    },
    {
      id: 'delete-selected',
      title: '批量：移入回收站',
      hint: '需先选中',
      run: () => window.dispatchEvent(new CustomEvent('leaf:delete-selected'))
    },
    ...TOOLS.map((tool) => ({
      id: `tool-${tool.id}`,
      title: `工具：${tool.name}`,
      hint: '工具箱',
      run: () => router.push({ path: '/tools', query: { tool: tool.id } })
    })),
    { id: 'open-tools', title: '打开：工具箱', run: () => router.push('/tools') },
    {
      id: 'open-actions',
      title: '打开：素材动作',
      hint: '弹窗',
      run: () => window.dispatchEvent(new CustomEvent('leaf:open-actions'))
    },
    {
      id: 'go-snippets',
      title: '打开：代码片段',
      hint: '效率模块',
      run: () => router.push('/snippets')
    },
    {
      id: 'go-pomodoro',
      title: '打开：番茄钟',
      hint: '效率模块',
      run: () => router.push('/pomodoro')
    },
    {
      id: 'go-notes',
      title: '打开：笔记',
      hint: '效率模块',
      run: () => router.push('/notes')
    },
    {
      id: 'go-ai',
      title: '打开：AI 对话',
      hint: '效率模块',
      run: () => router.push('/ai')
    },
    {
      id: 'go-reminders',
      title: '打开：提醒',
      hint: '效率模块',
      run: () => router.push('/reminders')
    },
    {
      id: 'go-calendar',
      title: '打开：日历',
      hint: '效率模块',
      run: () => router.push('/calendar')
    },
    {
      id: 'open-launcher',
      title: '唤起：胶囊启动器',
      hint: '效率模块',
      run: () => void window.api.frond.launcher.show()
    },
    {
      id: 'open-focus-shield',
      title: '打开：专注护盾',
      hint: '效率模块',
      run: () => void window.api.frond.shield.show()
    },
    {
      id: 'copy-latest-shot',
      title: '复制：最近截图',
      hint: '效率模块',
      run: () => {
        void window.api.frond.shots
          .copyLatest()
          .then((res) => {
            if (res.ok) toast.success(`已复制：${res.fileName ?? '最近截图'}（可直接粘贴）`)
            else toast.warning('未复制最近截图', { description: res.error })
          })
          .catch((error: Error) => {
            toast.error('复制最近截图失败', { description: error.message })
          })
      }
    },
    { id: 'go-stats', title: '打开：统计面板', run: () => router.push('/stats') },
    { id: 'go-settings', title: '打开：设置', run: () => router.push('/settings') },
    { id: 'go-help', title: '打开：帮助与快捷键', run: () => router.push('/help') },
    { id: 'go-about', title: '打开：关于', run: () => router.push('/about') }
  ]
  const q = query.value.trim().toLowerCase()
  if (!q) {
    const recent: Cmd[] = searchHistory.value.slice(0, 5).map((term, i) => ({
      id: `search-history-${i}`,
      title: `搜索：${term}`,
      hint: '最近搜索',
      run: () => runSearch(term)
    }))
    return [...recent, ...list]
  }
  return list.filter((c) => c.title.toLowerCase().includes(q))
})

/** 命令执行统一先回图库（视图/新建类命令的模态都挂在 photos 视图） */
function goView(view: string, title: string): void {
  tabs.setView(view, title)
  if (router.currentRoute.value.path !== '/photos') {
    router.push('/photos').catch(() => {})
  }
}

function setLayout(layout: 'grid' | 'waterfall' | 'list' | 'auto'): void {
  tabs.active.layout = layout
  tabs.persist()
  if (router.currentRoute.value.path !== '/photos') {
    router.push('/photos').catch(() => {})
  }
  toast.success(
    `布局已切换为${layout === 'grid' ? '方格' : layout === 'list' ? '列表' : layout === 'waterfall' ? '瀑布流' : '自适应'}`
  )
}

/** E-19：自然语言只做“一条指令”，搜索走搜索框，写动作走既有确认入口 */
function runNl(cmd: NlCommand): void {
  if (cmd.kind === 'search') {
    runSearch(cmd.text)
    return
  }
  if (cmd.kind !== 'action') return
  goView('all', '全部')
  const events: Record<string, string> = {
    rate: 'leaf:batch-rating',
    favorite: 'leaf:toggle-favorite-selected',
    tag: 'leaf:batch-tag',
    move: 'leaf:move-selected',
    delete: 'leaf:delete-selected',
    export: 'leaf:export-selected'
  }
  if (cmd.action === 'rename') {
    actions.batchRenameOpen.value = true
    return
  }
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent(events[cmd.action], { detail: cmd.value }))
  }, 30)
}

const filtered = computed<Cmd[]>(() => {
  const raw = query.value.trim()
  if (!raw) return commands.value
  const base = commands.value.filter((c) => c.title.toLowerCase().includes(raw.toLowerCase()))
  const nl = parseNlCommand(raw)
  const searchCmd: Cmd = {
    id: 'search-query',
    title: `搜索素材：“${raw}”`,
    hint: '回车搜索',
    run: () => runSearch(raw)
  }
  if (nl.kind === 'unknown') return [searchCmd, ...base]
  return [
    {
      id: 'nl-command',
      title: describeNlCommand(nl),
      hint: '自然语言 · 回车执行',
      run: () => runNl(nl)
    },
    ...(nl.kind === 'search' ? [] : [searchCmd]),
    ...base
  ]
})

watch(filtered, () => {
  activeIdx.value = 0
})

function exec(cmd: Cmd): void {
  palette.close()
  query.value = ''
  cmd.run()
}

const onKeyDown = (e: KeyboardEvent): void => {
  // ⌘K / Ctrl+K 唤起（全路由可用）
  if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K') && !e.altKey && !e.shiftKey) {
    e.preventDefault()
    palette.toggle()
    return
  }

  if (!palette.isOpen.value) return
  if (e.key === 'Escape') {
    // 层级裁决（审查 P2-34）：模态叠加在面板之上时 Esc 先关模态
    if (escScope && isEscTop(escScope)) {
      e.preventDefault()
      palette.close()
    }
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIdx.value = Math.min(activeIdx.value + 1, filtered.value.length - 1)
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIdx.value = Math.max(activeIdx.value - 1, 0)
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    const cmd = filtered.value[activeIdx.value]
    if (cmd) exec(cmd)
  }
}

watch(
  () => palette.isOpen.value,
  async (open) => {
    if (open) {
      escScope = pushEscScope()
      query.value = ''
      activeIdx.value = 0
      refreshSearchHistory()
      await nextTick()
      inputRef.value?.focus()
    } else if (escScope) {
      popEscScope(escScope)
      escScope = null
    }
  }
)

/** 可改快捷键（useShortcutDispatcher）按命令 id 直达执行 */
function onRunCommand(e: Event): void {
  const id = (e as CustomEvent).detail
  if (typeof id !== 'string') return
  const cmd = commands.value.find((c) => c.id === id)
  if (!cmd) return
  palette.close()
  query.value = ''
  cmd.run()
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('leaf:run-command', onRunCommand)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('leaf:run-command', onRunCommand)
  // 卸载时若面板仍开着，出栈防止 Esc 栈泄漏（审查 P2-34）
  if (escScope) {
    popEscScope(escScope)
    escScope = null
  }
})
</script>

<template>
  <teleport to="body">
    <div
      v-if="palette.isOpen.value"
      class="fixed inset-0 z-[1200] flex items-start justify-center bg-overlay pt-[14vh] backdrop-blur-[2px]"
      @click.self="palette.close()"
    >
      <div
        class="w-[min(600px,92vw)] overflow-hidden rounded-lg border border-line-default bg-surface-3 shadow-lg"
      >
        <div class="flex items-center gap-2 border-b border-line-subtle px-3 py-2.5">
          <AppIcon icon="ic_search" :size="16" class="text-fg-muted" />
          <NInput
            ref="inputRef"
            v-model:value="query"
            placeholder="搜索命令、跳转视图…"
            class="flex-1"
          />
          <kbd class="rounded bg-surface-hover px-1.5 py-0.5 text-3xs text-fg-muted">ESC</kbd>
        </div>
        <ul class="max-h-[50vh] overflow-y-auto py-1">
          <li v-if="filtered.length === 0" class="px-4 py-6 text-center text-xs text-fg-muted">
            没有匹配的命令
          </li>
          <li v-for="(cmd, idx) in filtered" :key="cmd.id">
            <NButton
              quaternary
              class="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm transition-colors duration-instant"
              :class="
                idx === activeIdx
                  ? 'bg-brand-500/12 text-fg-brand'
                  : 'text-fg-primary hover:bg-surface-hover'
              "
              @mouseenter="activeIdx = idx"
              @click="exec(cmd)"
            >
              <span class="min-w-0 flex-1 truncate">{{ cmd.title }}</span>
              <span v-if="cmd.hint" class="shrink-0 text-3xs text-fg-muted">{{ cmd.hint }}</span>
            </NButton>
          </li>
        </ul>
      </div>
    </div>
  </teleport>
</template>
