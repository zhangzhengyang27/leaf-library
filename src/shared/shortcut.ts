/**
 * G-02：快捷键定义与冲突检测（主进程/渲染层共用，纯函数）。
 *
 * 只有真正接在原生菜单里的动作才会因改键生效；原生编辑角色（撤销/复制/粘贴）
 * 属于系统级语义，不开放改键，避免把文本框里的 ⌘C 改坏。
 */

export type ShortcutGroup = '文件' | '查找' | '整理' | '视图' | '模块'

export interface ShortcutDef {
  id: string
  label: string
  group: ShortcutGroup
  /** 空串 = 默认不绑定，用户可自行指定 */
  defaultAccelerator: string
}

/** 38 个可配置入口：菜单动作 + 模块直达。编辑角色键不在内。 */
export const SHORTCUT_DEFS: ShortcutDef[] = [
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
    values[def.id] = norm
  }
  const conflicts = findConflicts(values)
  return { ok: conflicts.length === 0, values, conflicts }
}
