import { computed, nextTick, ref, watch } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import {
  clearSearchAnalytics,
  getSearchAnalyticsSummary,
  isSearchAnalyticsEnabled,
  setSearchAnalyticsEnabled
} from '@renderer/utils/searchAnalytics'
import { isSearchAliasEnabled, setSearchAliasEnabled } from '@renderer/utils/searchAliasPref'
import { searchSettingsItems, type SettingsItemEntry } from './settingsItemIndex'

export function useSettingsNav(ctx: SettingsCtx): SettingsCtx {
  const { route } = ctx
  // ── 左侧导航（Eagle 同序）──

  const NAV: Array<{ id: string; label: string; icon?: string; glyph?: string }> = [
    { id: 'general', label: '常用', icon: 'ic_home' },
    { id: 'sidebar', label: '左栏', icon: 'ic_toggle-sidebar' },
    { id: 'control', label: '操控', icon: 'ic-settings' },
    { id: 'shortcuts', label: '快捷键', glyph: '⌘' },
    { id: 'screenshot', label: '截图', glyph: '✂' },
    { id: 'notification', label: '通知', icon: 'ic_notification' },
    { id: 'privacy', label: '隐私与数据', icon: 'ic-lock' },
    { id: 'autoimport', label: '自动导入', icon: 'ic_download' },
    { id: 'ai', label: 'AI 模型与任务', icon: 'ic-ai' },
    { id: 'mcp', label: 'MCP 工具', glyph: '⚙' },
    { id: 'plugins', label: '插件', icon: 'ic-toolbar-plugin' },
    { id: 'frond', label: '效率模块', icon: 'ic-toolbar-action' },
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
      keywords: [
        '主题',
        '外观',
        '深色',
        '浅色',
        '备份',
        '自动备份',
        '回收站',
        '保留',
        '语言',
        '色彩管理',
        'sRGB',
        'P3',
        '欢迎引导',
        '新手引导',
        'onboarding',
        '代理',
        '网络代理',
        'proxy'
      ]
    },
    sidebar: { group: 'organize', keywords: ['左栏', '侧栏', '显示项', '智能文件夹', '文件夹组'] },
    control: {
      group: 'preview',
      keywords: ['操控', '双击', '单击', '滚轮', '缩放', '预览', '悬停放大', '鼠标']
    },
    shortcuts: { group: 'preview', keywords: ['快捷键', '键盘', 'hotkey'] },
    screenshot: { group: 'collect', keywords: ['截图', '截屏', '屏幕'] },
    notification: {
      group: 'system',
      keywords: ['通知', '提醒', '声音', '音效', '提示音', 'sound']
    },
    privacy: {
      group: 'system',
      keywords: ['密码', '锁', '隐私', '加密', '数据', '日志', '上报', '遥测', '崩溃', '诊断']
    },
    autoimport: {
      group: 'collect',
      keywords: ['导入', '监控文件夹', '自动导入', 'watch', 'IPTC', 'XMP', '关键字', '元数据']
    },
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
    mcp: {
      group: 'automation',
      keywords: [
        'mcp',
        '工具',
        '外部工具',
        '模型上下文协议',
        '服务端',
        '客户端',
        '令牌',
        'token',
        '审批',
        'claude',
        'stdio',
        'http'
      ]
    },
    plugins: { group: 'automation', keywords: ['插件', '扩展', 'plugin'] },
    frond: {
      group: 'automation',
      keywords: [
        '效率',
        '模块',
        '启动器',
        '胶囊',
        '导入',
        'frond',
        '代码片段',
        '番茄钟',
        '笔记',
        '提醒'
      ]
    },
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

  const navItemResults = computed(() => {
    if (!navQuery.value.trim()) return []
    return searchSettingsItems(navQuery.value).map((item) => ({
      ...item,
      tabLabel: NAV.find((n) => n.id === item.tab)?.label ?? item.tab
    }))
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

  /** 搜索结果点具体设置项：跳到所属页签并滚动到页内锚点（若有） */
  function gotoSettingItem(item: Pick<SettingsItemEntry, 'tab' | 'anchor'>): void {
    if (item.anchor) gotoAnchor(item.tab, item.anchor)
    else gotoTab(item.tab)
  }

  /** 设置页内定位（如“自动备份”在常用页中间，搜索/推荐卡片点进来要滚到位置） */
  function gotoAnchor(tab: string, anchor: string): void {
    gotoTab(tab)
    void nextTick(() => document.getElementById(anchor)?.scrollIntoView({ block: 'center' }))
  }
  return {
    NAV,
    NAV_GROUPS,
    NAV_META,
    requestedTab,
    activeTab,
    searchAliasOn,
    toggleSearchAlias,
    searchAnalyticsOn,
    searchAnalyticsStats,
    toggleSearchAnalytics,
    resetSearchAnalytics,
    activeNav,
    navQuery,
    filteredNav,
    navItemResults,
    navSections,
    RECENT_TABS_KEY,
    loadRecentTabs,
    recentTabs,
    recentNav,
    gotoTab,
    gotoAnchor,
    gotoSettingItem
  }
}
