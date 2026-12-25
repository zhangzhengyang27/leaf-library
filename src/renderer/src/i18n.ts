import { createI18n } from 'vue-i18n'

/**
 * L-11：渲染层国际化入口。
 *
 * 约定：
 * - 只有 zh-CN 是“完整语言”，其余语言允许缺 key，fallback 到 zh-CN；
 * - 组件里只写 `t('domain.key')`，不要把中文再写回模板；
 * - 日期/数字走 `formatDate/formatNumber`，不要手拼 YYYY-MM-DD；
 * - 新增语言只加 `messages` 与 `SUPPORTED_LOCALES`，不改组件。
 */
export const SUPPORTED_LOCALES = [
  { code: 'zh-CN', labelKey: 'locales.zhCN', intl: 'zh-CN' },
  { code: 'zh-TW', labelKey: 'locales.zhTW', intl: 'zh-TW' },
  { code: 'en', labelKey: 'locales.en', intl: 'en' },
  { code: 'ja', labelKey: 'locales.ja', intl: 'ja' }
] as const

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]['code']

const STORAGE_KEY = 'leaf.locale'

const zhCN = {
  app: { name: 'Leaf 素材库' },
  common: {
    all: '全部',
    searchResults: '搜索结果 ({n})',
    skipToContent: '跳到主内容',
    back: '后退',
    forward: '前进',
    viewName: '视图名称',
    loading: '加载中…',
    selected: '未选择素材 | 已选 {n} 项',
    noSelection: '未选择素材'
  },
  routes: {
    photos: '素材库',
    tags: '标签管理',
    tools: '工具箱',
    stats: '素材库统计',
    settings: '设置',
    snippets: '代码片段',
    pomodoro: '番茄钟',
    notes: '笔记',
    reminders: '提醒',
    duplicateGroups: '重复图片',
    screenshotCapture: '截图',
    screenRecorderClip: '录屏剪辑',
    fallback: '已切换页面'
  },
  settings: {
    language: '语言',
    languageHint: '界面语言。切换后立即生效，未翻译的文案回退简体中文。'
  },
  locales: {
    zhCN: '简体中文',
    zhTW: '繁體中文',
    en: 'English',
    ja: '日本語'
  }
}

const zhTW: typeof zhCN = {
  app: { name: 'Leaf 素材庫' },
  common: {
    all: '全部',
    searchResults: '搜尋結果 ({n})',
    skipToContent: '跳到主內容',
    back: '後退',
    forward: '前進',
    viewName: '檢視名稱',
    loading: '載入中…',
    selected: '未選擇素材 | 已選 {n} 項',
    noSelection: '未選擇素材'
  },
  routes: {
    photos: '素材庫',
    tags: '標籤管理',
    tools: '工具箱',
    stats: '素材庫統計',
    settings: '設定',
    snippets: '程式碼片段',
    pomodoro: '番茄鐘',
    notes: '筆記',
    reminders: '提醒',
    duplicateGroups: '重複圖片',
    screenshotCapture: '截圖',
    screenRecorderClip: '錄屏剪輯',
    fallback: '已切換頁面'
  },
  settings: {
    language: '語言',
    languageHint: '介面語言。切換後立即生效，未翻譯文案回退簡體中文。'
  },
  locales: {
    zhCN: '简体中文',
    zhTW: '繁體中文',
    en: 'English',
    ja: '日本語'
  }
}

const en: typeof zhCN = {
  app: { name: 'Leaf Library' },
  common: {
    all: 'All',
    searchResults: 'Search results ({n})',
    skipToContent: 'Skip to main content',
    back: 'Back',
    forward: 'Forward',
    viewName: 'View name',
    loading: 'Loading…',
    selected: 'No assets selected | One asset selected | {n} assets selected',
    noSelection: 'No assets selected'
  },
  routes: {
    photos: 'Library',
    tags: 'Tags',
    tools: 'Toolbox',
    stats: 'Statistics',
    settings: 'Settings',
    snippets: 'Snippets',
    pomodoro: 'Pomodoro',
    notes: 'Notes',
    reminders: 'Reminders',
    duplicateGroups: 'Duplicates',
    screenshotCapture: 'Screenshot',
    screenRecorderClip: 'Screen recording',
    fallback: 'Page changed'
  },
  settings: {
    language: 'Language',
    languageHint:
      'UI language. Applies immediately; untranslated text falls back to Simplified Chinese.'
  },
  locales: {
    zhCN: '简体中文',
    zhTW: '繁體中文',
    en: 'English',
    ja: '日本語'
  }
}

const ja: typeof zhCN = {
  app: { name: 'Leaf ライブラリ' },
  common: {
    all: 'すべて',
    searchResults: '検索結果 ({n})',
    skipToContent: 'メインコンテンツへ移動',
    back: '戻る',
    forward: '進む',
    viewName: 'ビュー名',
    loading: '読み込み中…',
    selected: '素材が選択されていません | {n} 件選択',
    noSelection: '素材が選択されていません'
  },
  routes: {
    photos: 'ライブラリ',
    tags: 'タグ管理',
    tools: 'ツールボックス',
    stats: '統計',
    settings: '設定',
    snippets: 'スニペット',
    pomodoro: 'ポモドーロ',
    notes: 'ノート',
    reminders: 'リマインダー',
    duplicateGroups: '重複画像',
    screenshotCapture: 'スクリーンショット',
    screenRecorderClip: '画面録画',
    fallback: 'ページを切り替えました'
  },
  settings: {
    language: '言語',
    languageHint: 'UI の言語。すぐに反映され、未翻訳の文言は簡体字中国語にフォールバックします。'
  },
  locales: {
    zhCN: '简体中文',
    zhTW: '繁體中文',
    en: 'English',
    ja: '日本語'
  }
}

export const messages = { 'zh-CN': zhCN, 'zh-TW': zhTW, en, ja }

/**
 * CSP 收口：vue-i18n 默认会在运行时用 `new Function` 编译消息模板，而
 * index.html 的 script-src 明确没有 unsafe-eval，生产包会整页白屏。
 * 这里把「纯字符串 + {n} 插值 + | 复数」预编译成消息函数（vue-i18n 原生支持
 * MessageFunction），既不放开 eval，也不牺牲 formatSelected 的复数语义。
 */
type MessageContextLike = {
  named: (key: string) => unknown
  plural: (messages: string[]) => string
}

function compileMessage(raw: string): (ctx: MessageContextLike) => string {
  const branches = raw.split('|').map((s) => s.trim())
  return (ctx) => {
    const template = branches.length > 1 ? ctx.plural(branches) : branches[0]
    return template.replace(/\{(\w+)\}/g, (_m, key: string) => String(ctx.named(key) ?? ''))
  }
}

function compileMessages(node: unknown): unknown {
  if (typeof node === 'string') return compileMessage(node)
  if (node && typeof node === 'object') {
    return Object.fromEntries(
      Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, compileMessages(v)])
    )
  }
  return node
}

function detectLocale(): LocaleCode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (SUPPORTED_LOCALES.some((l) => l.code === saved)) return saved as LocaleCode
    const nav = navigator.language.toLowerCase()
    if (nav.startsWith('zh-tw') || nav.startsWith('zh-hk')) return 'zh-TW'
    if (nav.startsWith('en')) return 'en'
    if (nav.startsWith('ja')) return 'ja'
  } catch {
    /* SSR/测试环境 */
  }
  return 'zh-CN'
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLocale(),
  fallbackLocale: 'zh-CN',
  messages: compileMessages(messages) as typeof messages
})

export function currentLocale(): LocaleCode {
  return i18n.global.locale.value as LocaleCode
}

export function setLocale(code: LocaleCode): void {
  i18n.global.locale.value = code
  try {
    localStorage.setItem(STORAGE_KEY, code)
  } catch {
    /* 隐私模式写不进不阻塞切换 */
  }
}

function intlLocale(): string {
  return SUPPORTED_LOCALES.find((l) => l.code === currentLocale())?.intl ?? 'zh-CN'
}

/** 日期/时间统一入口：新增语言只改 intl 映射 */
export function formatDate(value: number | Date, withTime = false): string {
  const d = value instanceof Date ? value : new Date(value)
  return new Intl.DateTimeFormat(intlLocale(), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
  }).format(d)
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(intlLocale()).format(value)
}

/** 复数示例：中文无复数，英文/日文按 vue-i18n 管道语法取分支 */
export function formatSelected(count: number): string {
  const { t } = i18n.global
  return t('common.selected', { n: formatNumber(count) }, count)
}
