/**
 * TitleBar 搜索框状态：输入同步、范围面板开合、最近搜索历史（localStorage）。
 */
import { onUnmounted, ref, watch } from 'vue'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useTitleBarSearch(deps: {
  tabs: { active: { searchKeyword: string } }
  search: { handleSearch: (value: string) => void }
}) {
  const { tabs, search } = deps
  const localSearchKeyword = ref(tabs.active.searchKeyword)

  watch(
    () => tabs.active.searchKeyword,
    (v) => {
      localSearchKeyword.value = v
    }
  )

  const handleSearchInput = (): void => {
    search.handleSearch(localSearchKeyword.value)
  }

  // ── 二十七轮：搜索框一比一对齐 Eagle 实测 ──
  // 结构：[🔍][˅] 输入框 [⊗/📷]；˅ 开关「搜索范围」面板（名称/文件夹名/文件夹描述/
  // 扩展名/标签/链接/注释 勾选集，全局记住）；输入即搜（实时过滤）+ ⊗ 清除；
  // 输入右缘 ⊗ 替换相机按钮（Eagle 同形态）。AI 开关与最近搜索收纳在范围面板底部（Leaf 增值区）。

  const HISTORY_KEY = 'leaf.search-history'
  const HISTORY_MAX = 20
  const searchPanelOpen = ref(false)
  const searchHistory = ref<string[]>(loadSearchHistory())

  function loadSearchHistory(): string[] {
    try {
      const raw = localStorage.getItem(HISTORY_KEY)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : []
    } catch {
      return []
    }
  }

  /** 回车提交时记入历史（去重、最新在前、截断上限） */
  function commitSearchHistory(): void {
    const term = localSearchKeyword.value.trim()
    if (!term) return
    searchHistory.value = [term, ...searchHistory.value.filter((s) => s !== term)].slice(
      0,
      HISTORY_MAX
    )
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(searchHistory.value))
    } catch {
      /* 存储满时静默 */
    }
  }

  function applyHistoryTerm(term: string): void {
    localSearchKeyword.value = term
    search.handleSearch(term)
    searchPanelOpen.value = false
  }

  function clearSearchHistory(): void {
    searchHistory.value = []
    try {
      localStorage.removeItem(HISTORY_KEY)
    } catch {
      /* 忽略 */
    }
  }

  /** ⊗ 清除：清空关键词并实时恢复视图（Eagle 同款清除按钮） */
  function clearSearchInput(): void {
    localSearchKeyword.value = ''
    search.handleSearch('')
  }

  const searchDropEl = ref<HTMLDivElement | null>(null)
  function onSearchDropMousedown(e: MouseEvent): void {
    if (searchDropEl.value && !searchDropEl.value.contains(e.target as Node)) {
      searchPanelOpen.value = false
    }
  }
  watch(searchPanelOpen, (open) => {
    if (open) document.addEventListener('mousedown', onSearchDropMousedown, true)
    else document.removeEventListener('mousedown', onSearchDropMousedown, true)
  })
  onUnmounted(() => document.removeEventListener('mousedown', onSearchDropMousedown, true))

  return {
    localSearchKeyword,
    handleSearchInput,
    searchPanelOpen,
    searchHistory,
    commitSearchHistory,
    applyHistoryTerm,
    clearSearchHistory,
    clearSearchInput,
    searchDropEl
  }
}
