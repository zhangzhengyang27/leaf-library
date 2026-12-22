/**
 * G-02：快捷键定义与冲突检测（主进程/渲染层共用，纯函数）。
 *
 * 只有真正接在原生菜单里的动作才会因改键生效；原生编辑角色（撤销/复制/粘贴）
 * 属于系统级语义，不开放改键，避免把文本框里的 ⌘C 改坏。
 */

export type ShortcutGroup =
  '文件' | '查找' | '整理' | '视图' | '模块' | '工具' | '导航' | '效率' | '设置' | '素材'

export interface ShortcutDef {
  id: string
  label: string
  group: ShortcutGroup
  /** 空串 = 默认不绑定，用户可自行指定 */
  defaultAccelerator: string
}

const CORE_SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'open-settings', label: '设置…', group: '文件', defaultAccelerator: 'CmdOrCtrl+,' },
  { id: 'import-folder', label: '导入文件夹…', group: '文件', defaultAccelerator: 'CmdOrCtrl+O' },
  {
    id: 'import-files',
    label: '导入文件…',
    group: '文件',
    defaultAccelerator: 'CmdOrCtrl+Shift+O'
  },
  { id: 'bookmark', label: '收藏网址…', group: '文件', defaultAccelerator: 'CmdOrCtrl+L' },
  {
    id: 'new-smart',
    label: '新增智能文件夹…',
    group: '文件',
    defaultAccelerator: 'Alt+CmdOrCtrl+N'
  },
  { id: 'batch-rename', label: '批量重命名…', group: '文件', defaultAccelerator: '' },
  { id: 'convert-webp', label: '转换为 WebP…', group: '文件', defaultAccelerator: '' },
  { id: 'export-selected', label: '导出选中…', group: '文件', defaultAccelerator: '' },
  { id: 'remove-selected', label: '移除选中', group: '文件', defaultAccelerator: '' },
  { id: 'remove-all', label: '移除全部素材…', group: '文件', defaultAccelerator: '' },
  { id: 'lock', label: '设置密码锁…', group: '文件', defaultAccelerator: '' },
  { id: 'focus-search', label: '搜索素材', group: '查找', defaultAccelerator: 'CmdOrCtrl+F' },
  { id: 'command-palette', label: '命令面板', group: '查找', defaultAccelerator: 'CmdOrCtrl+K' },
  { id: 'duplicates', label: '相似查重…', group: '查找', defaultAccelerator: '' },
  { id: 'selection-mode', label: '选择模式', group: '查找', defaultAccelerator: '' },
  { id: 'organize-rating-1', label: '评分 1 星', group: '整理', defaultAccelerator: '' },
  { id: 'organize-rating-2', label: '评分 2 星', group: '整理', defaultAccelerator: '' },
  { id: 'organize-rating-3', label: '评分 3 星', group: '整理', defaultAccelerator: '' },
  { id: 'organize-rating-4', label: '评分 4 星', group: '整理', defaultAccelerator: '' },
  { id: 'organize-rating-5', label: '评分 5 星', group: '整理', defaultAccelerator: '' },
  { id: 'organize-rating-0', label: '取消评分', group: '整理', defaultAccelerator: '' },
  { id: 'organize-tag-add', label: '添加标签…', group: '整理', defaultAccelerator: '' },
  { id: 'organize-tag-copy', label: '复制标签', group: '整理', defaultAccelerator: '' },
  { id: 'organize-tag-paste', label: '粘贴标签', group: '整理', defaultAccelerator: '' },
  { id: 'organize-tag-clear', label: '清除标签', group: '整理', defaultAccelerator: '' },
  { id: 'organize-folder-add', label: '添加至文件夹…', group: '整理', defaultAccelerator: '' },
  { id: 'open-tags', label: '标签管理…', group: '视图', defaultAccelerator: '' },
  { id: 'layout-next', label: '切换布局', group: '视图', defaultAccelerator: 'CmdOrCtrl+\\' },
  { id: 'map', label: '地图视图', group: '视图', defaultAccelerator: '' },
  { id: 'toggle-theme', label: '切换深色/浅色主题', group: '视图', defaultAccelerator: '' },
  { id: 'launcher', label: '打开胶囊启动器', group: '视图', defaultAccelerator: 'Alt+Space' },
  ...Array.from({ length: 9 }, (_, i) => ({
    id: `module-${i + 1}`,
    label: `直达模块 ${i + 1}`,
    group: '模块' as const,
    defaultAccelerator: `CmdOrCtrl+${i + 1}`
  }))
]

/** 工具入口（与 toolCatalog 的 31 个工具一一对应，id 为 `tool-<toolId>`） */
const TOOL_SHORTCUT_IDS: Array<[id: string, name: string]> = [
  ['duplicates', '相似查重'],
  ['actions', '动作宏'],
  ['batch-organize', '批量整理'],
  ['transform', '批量旋转与翻转'],
  ['tags', '标签管理'],
  ['health', '库体检与存储分析'],
  ['batch-rename', '批量重命名'],
  ['convert', '格式转换'],
  ['export', '导出与预设'],
  ['metadata', '元数据清单'],
  ['backup', '备份与恢复'],
  ['image-compress', '图片压缩'],
  ['image-resize', '图片尺寸调整'],
  ['privacy-clean', '隐私与元数据清理'],
  ['video-compress', '视频压缩'],
  ['audio-convert', '音频转码'],
  ['extract-audio', '视频提取音频'],
  ['extract-frame', '视频截帧'],
  ['video-to-gif', '视频转 GIF'],
  ['screenshot', '截图设置'],
  ['bookmark', '书签收藏'],
  ['clip', '剪藏与 MCP'],
  ['autoimport', '自动导入与剪贴板'],
  ['eagle', 'Eagle 迁移'],
  ['ai', 'AI 模型与任务'],
  ['plugins', '插件中心'],
  ['stats', '统计面板'],
  ['migration', '整库迁移'],
  ['history', '操作历史'],
  ['developer', '性能与日志'],
  ['scripts', '开发脚本与文档']
]

const VIEW_COMMAND_SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'view-all', label: '视图：全部素材', group: '视图', defaultAccelerator: '' },
  { id: 'view-untagged', label: '视图：未加标签', group: '视图', defaultAccelerator: '' },
  { id: 'view-unsorted', label: '视图：未分类', group: '视图', defaultAccelerator: '' },
  { id: 'view-recent', label: '视图：最近添加', group: '视图', defaultAccelerator: '' },
  { id: 'view-recents', label: '视图：最近查看', group: '视图', defaultAccelerator: '' },
  { id: 'view-favorites', label: '视图：收藏', group: '视图', defaultAccelerator: '' },
  { id: 'view-trash', label: '视图：回收站', group: '视图', defaultAccelerator: '' },
  { id: 'layout-grid', label: '布局：方格', group: '视图', defaultAccelerator: '' },
  { id: 'layout-waterfall', label: '布局：瀑布流', group: '视图', defaultAccelerator: '' },
  { id: 'layout-list', label: '布局：列表', group: '视图', defaultAccelerator: '' },
  { id: 'layout-auto', label: '布局：自适应', group: '视图', defaultAccelerator: '' },
  { id: 'toggle-shuffle', label: '切换随机模式', group: '视图', defaultAccelerator: '' }
]

const COMMAND_SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'favorite-selected', label: '切换选中素材收藏', group: '素材', defaultAccelerator: '' },
  { id: 'ai-summary-selected', label: 'AI 批量摘要与标签…', group: '素材', defaultAccelerator: '' },
  { id: 'open-actions', label: '素材动作弹窗…', group: '素材', defaultAccelerator: '' },
  { id: 'photo-copy-files', label: '复制选中文件', group: '素材', defaultAccelerator: '' },
  { id: 'photo-copy-path', label: '复制文件路径', group: '素材', defaultAccelerator: '' },
  { id: 'photo-duplicate', label: '创建副本（单选）', group: '素材', defaultAccelerator: '' },
  { id: 'photo-rename', label: '重命名选中项（单选）', group: '素材', defaultAccelerator: '' },
  { id: 'photo-create-folder', label: '新建文件夹', group: '素材', defaultAccelerator: '' },
  { id: 'photo-tag-filter', label: '打开标签筛选', group: '素材', defaultAccelerator: '' },
  { id: 'photo-search', label: '聚焦素材搜索框', group: '素材', defaultAccelerator: '' },
  { id: 'photo-select-all', label: '全选当前视图', group: '素材', defaultAccelerator: '' },
  { id: 'photo-brief-mode', label: '简报模式（全屏预览）', group: '素材', defaultAccelerator: '' },
  {
    id: 'photo-advanced-mode',
    label: '高级模式（检查器展开）',
    group: '素材',
    defaultAccelerator: ''
  },
  { id: 'photo-grayscale', label: '黑白预览', group: '素材', defaultAccelerator: '' },
  {
    id: 'photo-toggle-favorite',
    label: '切换收藏选中项（素材库）',
    group: '素材',
    defaultAccelerator: ''
  },
  { id: 'photo-delete', label: '移入回收站（选中项）', group: '素材', defaultAccelerator: '' }
]

const NAVIGATION_SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'go-photos', label: '前往：素材库', group: '导航', defaultAccelerator: '' },
  { id: 'go-tags', label: '前往：标签', group: '导航', defaultAccelerator: '' },
  { id: 'go-tools', label: '前往：工具箱', group: '导航', defaultAccelerator: '' },
  { id: 'go-stats', label: '前往：统计面板', group: '导航', defaultAccelerator: '' },
  { id: 'go-settings', label: '前往：设置', group: '导航', defaultAccelerator: '' },
  { id: 'go-help', label: '前往：帮助与快捷键', group: '导航', defaultAccelerator: '' },
  { id: 'go-about', label: '前往：关于', group: '导航', defaultAccelerator: '' },
  { id: 'go-snippets', label: '前往：代码片段', group: '导航', defaultAccelerator: '' },
  { id: 'go-pomodoro', label: '前往：番茄钟', group: '导航', defaultAccelerator: '' },
  { id: 'go-notes', label: '前往：笔记', group: '导航', defaultAccelerator: '' },
  { id: 'go-ai', label: '前往：AI 对话', group: '导航', defaultAccelerator: '' },
  { id: 'go-reminders', label: '前往：提醒', group: '导航', defaultAccelerator: '' },
  { id: 'go-calendar', label: '前往：日历', group: '导航', defaultAccelerator: '' }
]

const EFFICIENCY_SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'open-mini-browser', label: '打开迷你浏览器', group: '效率', defaultAccelerator: '' },
  { id: 'open-plugins', label: '打开插件中心…', group: '效率', defaultAccelerator: '' },
  { id: 'open-focus-shield', label: '打开专注护盾', group: '效率', defaultAccelerator: '' },
  { id: 'focus-main-window', label: '唤回主窗口', group: '效率', defaultAccelerator: '' },
  { id: 'copy-latest-shot', label: '复制最近截图', group: '效率', defaultAccelerator: '' }
]

const SETTINGS_TABS: Array<[id: string, label: string]> = [
  ['general', '常用'],
  ['sidebar', '左栏'],
  ['control', '操控'],
  ['shortcuts', '快捷键'],
  ['screenshot', '截图'],
  ['notification', '通知'],
  ['privacy', '隐私与数据'],
  ['autoimport', '自动导入'],
  ['ai', 'AI 模型与任务'],
  ['mcp', 'MCP 工具'],
  ['plugins', '插件'],
  ['frond', '效率模块'],
  ['clip', '剪藏'],
  ['developer', '开发者选项']
]

const SETTINGS_SHORTCUT_DEFS: ShortcutDef[] = SETTINGS_TABS.map(([id, label]) => ({
  id: `settings-${id}`,
  label: `设置页签：${label}`,
  group: '设置' as const,
  defaultAccelerator: ''
}))

const TOOL_SHORTCUT_DEFS: ShortcutDef[] = TOOL_SHORTCUT_IDS.map(([id, name]) => ({
  id: `tool-${id}`,
  label: `工具：${name}`,
  group: '工具' as const,
  defaultAccelerator: ''
}))

/** 131 个可配置入口（40 个默认绑定菜单/模块/启动器 + 91 个可自行绑定的导航/工具/素材动作） */
export const SHORTCUT_DEFS: ShortcutDef[] = [
  ...CORE_SHORTCUT_DEFS,
  ...VIEW_COMMAND_SHORTCUT_DEFS,
  ...COMMAND_SHORTCUT_DEFS,
  ...NAVIGATION_SHORTCUT_DEFS,
  ...EFFICIENCY_SHORTCUT_DEFS,
  ...SETTINGS_SHORTCUT_DEFS,
  ...TOOL_SHORTCUT_DEFS
]

export type ShortcutMap = Record<string, string>

const MODIFIER_ALIASES: Record<string, string> = {
  cmd: 'CmdOrCtrl',
  command: 'CmdOrCtrl',
  cmdorctrl: 'CmdOrCtrl',
  ctrl: 'CmdOrCtrl',
  control: 'CmdOrCtrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super'
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  space: 'Space',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  plus: 'Plus',
  comma: 'Comma',
  period: 'Period',
  slash: 'Slash',
  backslash: 'Backslash',
  minus: 'Minus',
  equal: 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backquote'
}

/**
 * 把用户输入归一成 Electron accelerator；非法返回 null。
 * 允许 `CmdOrCtrl+Shift+O`、`Ctrl+Alt+1`、`F5`、`Escape` 等。
 */
export function normalizeAccelerator(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text) return ''
  const parts = text
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) return ''
  const keyRaw = parts.pop()!
  const keyLower = keyRaw.toLowerCase()
  let key: string
  if (KEY_ALIASES[keyLower]) key = KEY_ALIASES[keyLower]!
  else if (/^f([1-9]|1\d|2[0-4])$/i.test(keyRaw)) key = keyRaw.toUpperCase()
  else if (/^[a-z]$/i.test(keyRaw)) key = keyRaw.toUpperCase()
  else if (/^\d$/.test(keyRaw)) key = keyRaw
  else if (keyRaw.length === 1) {
    // 其它单字符（/, -, = 等）必须是已知符号，避免把中文/表情当按键
    if (!/[!-~]/.test(keyRaw)) return null
    key = keyRaw
  } else return null

  const mods = new Set<string>()
  for (const p of parts) {
    const m = MODIFIER_ALIASES[p.toLowerCase()]
    if (!m) return null
    mods.add(m)
  }
  const order = ['CmdOrCtrl', 'Alt', 'Shift', 'Super']
  const ordered = order.filter((m) => mods.has(m))
  return [...ordered, key].join('+')
}

/** 冲突比较键：修饰键顺序无关、大小写无关 */
export function shortcutKey(accelerator: string): string {
  const norm = normalizeAccelerator(accelerator)
  if (!norm) return ''
  return norm.toLowerCase()
}

export function findConflicts(map: ShortcutMap): Array<{ key: string; ids: string[] }> {
  const byKey = new Map<string, string[]>()
  for (const def of SHORTCUT_DEFS) {
    const value = map[def.id] ?? def.defaultAccelerator
    const key = shortcutKey(value)
    if (!key) continue
    const list = byKey.get(key) ?? []
    list.push(def.id)
    byKey.set(key, list)
  }
  return [...byKey.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({ key, ids }))
}

/** 系统编辑角色键：不开放给应用内动作，避免覆盖输入框内复制/粘贴语义 */
const RESERVED_SHORTCUT_KEYS = new Set([
  'cmdorctrl+z',
  'cmdorctrl+shift+z',
  'cmdorctrl+x',
  'cmdorctrl+c',
  'cmdorctrl+v',
  'cmdorctrl+shift+v',
  'cmdorctrl+a'
])

/** 渲染层键盘事件的最小子集（便于纯函数单测） */
export interface ShortcutKeyEventLike {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const CODE_TO_ACCEL_KEY: Record<string, string> = {
  Escape: 'Escape',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Space: 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Comma: 'Comma',
  Period: 'Period',
  Slash: 'Slash',
  Backslash: 'Backslash',
  Minus: 'Minus',
  Equal: 'Equal',
  BracketLeft: 'BracketLeft',
  BracketRight: 'BracketRight',
  Semicolon: 'Semicolon',
  Quote: 'Quote',
  Backquote: 'Backquote',
  NumpadAdd: 'Plus'
}

function eventAccelKey(e: ShortcutKeyEventLike): string {
  const code = e.code ?? ''
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code
  if (CODE_TO_ACCEL_KEY[code]) return CODE_TO_ACCEL_KEY[code]!
  const raw = e.key.length === 1 ? e.key.toUpperCase() : e.key
  return KEY_ALIASES[raw.toLowerCase()] ?? raw
}

/** 判断键盘事件是否命中 Electron accelerator（修饰键精确匹配、忽略多余修饰键） */
export function eventMatchesAccelerator(
  e: ShortcutKeyEventLike,
  accelerator: string,
  isMac = false
): boolean {
  const norm = normalizeAccelerator(accelerator)
  if (!norm) return false
  const parts = norm.split('+').filter(Boolean)
  const wantKey = parts.pop()
  if (!wantKey) return false
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  const wantCmdOrCtrl = mods.has('cmdorctrl')
  const wantAlt = mods.has('alt')
  const wantShift = mods.has('shift')
  const wantSuper = mods.has('super')
  if (!!e.shiftKey !== wantShift) return false
  if (!!e.altKey !== wantAlt) return false
  if (isMac) {
    // macOS：CmdOrCtrl 与 Super 都落在 Command 键上
    if (!!e.metaKey !== (wantCmdOrCtrl || wantSuper)) return false
    if (e.ctrlKey) return false
  } else {
    if (!!e.ctrlKey !== wantCmdOrCtrl) return false
    if (!!e.metaKey !== wantSuper) return false
  }
  return eventAccelKey(e).toLowerCase() === wantKey.toLowerCase()
}

export interface ShortcutValidation {
  ok: boolean
  values: ShortcutMap
  conflicts: Array<{ key: string; ids: string[] }>
  error?: string
}

/** 校验并补齐默认值；有冲突/非法按键时 ok=false，但仍返回可展示的值 */
export function validateShortcutMap(input: unknown): ShortcutValidation {
  const outer = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  // 允许直接传 { version, values } 的导出文件
  const raw =
    outer.values && typeof outer.values === 'object'
      ? (outer.values as Record<string, unknown>)
      : outer
  const values: ShortcutMap = {}
  for (const def of SHORTCUT_DEFS) {
    const value = Object.prototype.hasOwnProperty.call(raw, def.id)
      ? raw[def.id]
      : def.defaultAccelerator
    const norm = normalizeAccelerator(value)
    if (norm === null) {
      return {
        ok: false,
        values,
        conflicts: [],
        error: `${def.label} 的按键无法识别：${String(value)}`
      }
    }
    if (norm && RESERVED_SHORTCUT_KEYS.has(norm.toLowerCase())) {
      return {
        ok: false,
        values,
        conflicts: [],
        error: `${def.label} 的按键与系统编辑快捷键冲突：${norm}`
      }
    }
    values[def.id] = norm
  }
  const conflicts = findConflicts(values)
  return { ok: conflicts.length === 0, values, conflicts }
}
