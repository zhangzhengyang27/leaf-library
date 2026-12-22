/**
 * Leaf × Frond · 插件运行时公共协议（清洗 / 解析 / 版本比较）
 *
 * 迁移自 Frond `src/shared/plugin-protocol.ts` 的在用部分，剔除 React/UI 耦合：
 * - manifest 声明：命令参数、偏好声明、上下文动作、搜索条目
 * - 声明式 List / React 视图归一与表单解析（preload 绘制 + 主进程校验共用）
 * - 权限白名单、可打开 URL、alert 请求与版本比较
 *
 * 所有输入都被视为不可信插件载荷：非法项剔除、字段截断、数量封顶（fail-closed）。
 */

export type PluginApiMode = 'data' | 'react'

export type PluginPermission =
  'clipboard.read' | 'clipboard.write' | 'fs.open' | 'net' | 'schedule' | 'ai.run' | 'notifications'

export const PLUGIN_PERMISSION_LABELS: Record<PluginPermission, string> = {
  'clipboard.read': '读取剪贴板',
  'clipboard.write': '写入剪贴板',
  'fs.open': '打开本地文件',
  net: '访问网络',
  schedule: '按计划运行本插件的命令',
  'ai.run': '把选中内容发送到 AI 模型',
  notifications: '发送系统通知'
}

export function isPluginPermission(value: unknown): value is PluginPermission {
  return typeof value === 'string' && value in PLUGIN_PERMISSION_LABELS
}

// ─── 命令参数 ───

export type PluginArgumentType = 'text' | 'password' | 'dropdown'

export interface PluginArgumentOption {
  title: string
  value: string
}

export interface PluginArgument {
  name: string
  type?: PluginArgumentType
  placeholder?: string
  required?: boolean
  data?: PluginArgumentOption[]
}

export const PLUGIN_MAX_ARGUMENTS = 3
export const PLUGIN_MAX_ARGUMENT_OPTIONS = 20
const ARGUMENT_TYPES: ReadonlySet<string> = new Set(['text', 'password', 'dropdown'])

function isValidArgOption(o: unknown): o is PluginArgumentOption {
  if (typeof o !== 'object' || o === null) return false
  const rec = o as PluginArgumentOption
  return (
    typeof rec.title === 'string' &&
    rec.title.trim() !== '' &&
    typeof rec.value === 'string' &&
    rec.value.trim() !== ''
  )
}

export function sanitizePluginArguments(raw: unknown): PluginArgument[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: PluginArgument[] = []
  for (const item of raw) {
    if (out.length >= PLUGIN_MAX_ARGUMENTS) break
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.name !== 'string' || rec.name.trim() === '') continue
    if (seen.has(rec.name)) continue
    seen.add(rec.name)
    const type: PluginArgumentType =
      typeof rec.type === 'string' && ARGUMENT_TYPES.has(rec.type)
        ? (rec.type as PluginArgumentType)
        : 'text'
    const arg: PluginArgument = { name: rec.name, type }
    if (typeof rec.placeholder === 'string') arg.placeholder = rec.placeholder.slice(0, 200)
    if (rec.required === true) arg.required = true
    if (type === 'dropdown') {
      const data = Array.isArray(rec.data)
        ? rec.data.filter(isValidArgOption).slice(0, PLUGIN_MAX_ARGUMENT_OPTIONS)
        : []
      if (data.length === 0) arg.type = 'text'
      else arg.data = data
    }
    out.push(arg)
  }
  return out
}

// ─── 命令形态 ───

export type PluginCommandMode = 'view' | 'action'

export function sanitizePluginCommandMode(raw: unknown): PluginCommandMode | undefined {
  return raw === 'action' || raw === 'view' ? raw : undefined
}

export function isActionCommand(
  commands: Array<{ code: string; mode?: PluginCommandMode }> | undefined,
  cmd: string | null
): boolean {
  if (!commands?.length || typeof cmd !== 'string') return false
  return commands.find((c) => c.code === cmd)?.mode === 'action'
}

// ─── 偏好声明 ───

export type PluginPreferenceType = 'text' | 'select' | 'checkbox'
export const PLUGIN_MAX_PREFERENCES = 20

export interface PluginPreference {
  name: string
  label: string
  type: PluginPreferenceType
  default?: string | boolean
  options?: string[]
}

export function sanitizePluginPreferences(raw: unknown): PluginPreference[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: PluginPreference[] = []
  for (const item of raw) {
    if (out.length >= PLUGIN_MAX_PREFERENCES) break
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.name !== 'string' || rec.name.trim() === '') continue
    if (rec.name.length > 64) continue
    if (seen.has(rec.name)) continue
    if (typeof rec.label !== 'string' || rec.label.trim() === '') continue
    seen.add(rec.name)
    let type: PluginPreferenceType
    if (rec.type === undefined) type = 'text'
    else if (rec.type === 'text' || rec.type === 'select' || rec.type === 'checkbox')
      type = rec.type
    else continue
    const pref: PluginPreference = { name: rec.name, label: rec.label.slice(0, 60), type }
    if (type === 'select') {
      const options = Array.isArray(rec.options)
        ? rec.options.filter(
            (o): o is string => typeof o === 'string' && o !== '' && o.length <= 120
          )
        : []
      if (options.length === 0) continue
      pref.options = options
      if (typeof rec.default === 'string' && options.includes(rec.default))
        pref.default = rec.default
    } else if (type === 'checkbox') {
      if (typeof rec.default === 'boolean') pref.default = rec.default
    } else if (typeof rec.default === 'string' && rec.default.length <= 500) {
      pref.default = rec.default
    }
    out.push(pref)
  }
  return out
}

// ─── 上下文动作（WP2-03 声明式）───

export type PluginContextKind = 'text' | 'file' | 'image' | 'url' | 'clipboard' | 'note'
const PLUGIN_CONTEXT_KINDS: PluginContextKind[] = [
  'text',
  'file',
  'image',
  'url',
  'clipboard',
  'note'
]

export interface PluginContextAction {
  id: string
  title: string
  contexts: PluginContextKind[]
  prompt: string
  output?: 'preview' | 'chat'
}

export interface PluginContextActionDef extends PluginContextAction {
  pluginId: string
  pluginName: string
  output: 'preview' | 'chat'
}

export const PLUGIN_MAX_CONTEXT_ACTIONS = 12
export const PLUGIN_CONTEXT_PROMPT_MAX = 4000

export function sanitizePluginContextActions(input: unknown): PluginContextAction[] {
  if (!Array.isArray(input)) return []
  const out: PluginContextAction[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    if (out.length >= PLUGIN_MAX_CONTEXT_ACTIONS) break
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : ''
    if (!id || id.length > 64 || seen.has(id)) continue
    if (!title || title.length > 60) continue
    if (!prompt || prompt.length > PLUGIN_CONTEXT_PROMPT_MAX) continue
    const contexts = Array.isArray(item.contexts)
      ? PLUGIN_CONTEXT_KINDS.filter((kind) => (item.contexts as unknown[]).includes(kind))
      : []
    if (contexts.length === 0) continue
    seen.add(id)
    out.push({ id, title, contexts, prompt, output: item.output === 'chat' ? 'chat' : 'preview' })
  }
  return out
}

// ─── 声明式 List / React 视图协议 ───

export interface PluginListItemIcon {
  value: string
  tintColor?: string
  dataUrl?: string
}
export type PluginListIcon = string | PluginListItemIcon

export interface PluginAccessoryTag {
  tag: string
  tone?: 'default' | 'success' | 'warn' | 'danger'
}

export interface PluginItemAction {
  label: string
  type: 'copy' | 'open' | 'callback'
  payload?: string
  hint?: string
  callbackId?: string
}

export interface PluginViewAction extends PluginItemAction {
  callbackId?: string
}

export interface PluginListItem {
  title: string
  subtitle?: string
  icon?: PluginListIcon
  keywords?: string[]
  accessories?: Array<string | PluginAccessoryTag>
  section?: string
  detail?: string
  detailFormat?: 'text' | 'markdown'
  actions: PluginItemAction[]
}

export interface PluginViewListItem extends PluginListItem {
  actions: PluginViewAction[]
}

export interface PluginViewSection {
  title?: string
  items: PluginViewListItem[]
}

export type PluginViewNode =
  | { $t: 'list'; sections?: PluginViewSection[]; items?: PluginViewListItem[] }
  | { $t: 'detail'; markdown?: string; text?: string; actions?: unknown }
  | { $t: 'form'; fields?: unknown; submitId?: string }

export const PLUGIN_MAX_VIEW_ITEMS = 300
export const PLUGIN_MAX_VIEW_TEXT = 100 * 1024
export const PLUGIN_MAX_SECTION_LEN = 40
export const PLUGIN_MAX_TAG_LEN = 12
export const PLUGIN_MAX_HUD_TITLE = 80
export const PLUGIN_MAX_SEARCH_ITEMS = 300
export const PLUGIN_MAX_SEARCH_KEYWORDS = 8

export function sanitizePluginListIcon(raw: unknown): PluginListIcon | undefined {
  if (typeof raw === 'string') {
    const v = raw.trim().slice(0, 40)
    return v === '' ? undefined : v
  }
  if (typeof raw !== 'object' || raw === null) return undefined
  const rec = raw as Record<string, unknown>
  if (typeof rec.value !== 'string') return undefined
  const value = rec.value.trim().slice(0, 40)
  if (value === '') return undefined
  const icon: PluginListItemIcon = { value }
  if (
    typeof rec.tintColor === 'string' &&
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(rec.tintColor)
  ) {
    icon.tintColor = rec.tintColor
  }
  if (typeof rec.dataUrl === 'string' && rec.dataUrl.startsWith('data:image/png;base64,')) {
    if (rec.dataUrl.length <= 65536) icon.dataUrl = rec.dataUrl
  }
  return icon
}

export function sanitizePluginSection(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const v = raw.trim().slice(0, PLUGIN_MAX_SECTION_LEN)
  return v === '' ? undefined : v
}

export function sanitizePluginAccessories(
  raw: unknown
): Array<string | PluginAccessoryTag> | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: Array<string | PluginAccessoryTag> = []
  const tones = new Set(['default', 'success', 'warn', 'danger'])
  for (const item of raw) {
    if (out.length >= 3) break
    if (typeof item === 'string') {
      const v = item.trim().slice(0, PLUGIN_MAX_TAG_LEN)
      if (v) out.push(v)
    } else if (typeof item === 'object' && item !== null) {
      const rec = item as Record<string, unknown>
      if (typeof rec.tag !== 'string') continue
      const tag = rec.tag.trim().slice(0, PLUGIN_MAX_TAG_LEN)
      if (!tag) continue
      const tone = typeof rec.tone === 'string' && tones.has(rec.tone) ? rec.tone : 'default'
      out.push({ tag, tone: tone as PluginAccessoryTag['tone'] })
    }
  }
  return out.length ? out : undefined
}

const PLUGIN_ACTION_TYPES: ReadonlySet<string> = new Set(['copy', 'open', 'callback'])

export function sanitizePluginItemAction(raw: unknown): PluginItemAction | null {
  if (typeof raw !== 'object' || raw === null) return null
  const rec = raw as Record<string, unknown>
  if (typeof rec.type !== 'string' || !PLUGIN_ACTION_TYPES.has(rec.type)) return null
  if (typeof rec.label !== 'string' || rec.label.trim() === '') return null
  const action: PluginItemAction = {
    label: rec.label.trim().slice(0, 60),
    type: rec.type as PluginItemAction['type']
  }
  if (typeof rec.payload === 'string') action.payload = rec.payload.slice(0, 4096)
  if (typeof rec.hint === 'string') action.hint = rec.hint.slice(0, 12)
  if (typeof rec.callbackId === 'string' && rec.callbackId.trim() !== '') {
    action.callbackId = rec.callbackId.trim().slice(0, 64)
  }
  return action
}

export function sanitizePluginListItems(raw: unknown): PluginViewListItem[] {
  if (!Array.isArray(raw)) return []
  const out: PluginViewListItem[] = []
  for (const item of raw) {
    if (out.length >= PLUGIN_MAX_VIEW_ITEMS) break
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.title !== 'string') continue
    const title = rec.title.trim().slice(0, 120)
    if (!title) continue
    const rawActions = Array.isArray(rec.actions) ? rec.actions : []
    const actions: PluginItemAction[] = []
    for (const a of rawActions) {
      const action = sanitizePluginItemAction(a)
      if (action) actions.push(action)
      if (actions.length >= 10) break
    }
    const parsed: PluginViewListItem = { title, actions }
    if (typeof rec.subtitle === 'string') parsed.subtitle = rec.subtitle.trim().slice(0, 200)
    const icon = sanitizePluginListIcon(rec.icon)
    if (icon !== undefined) parsed.icon = icon
    const section = sanitizePluginSection(rec.section)
    if (section) parsed.section = section
    if (typeof rec.detail === 'string') {
      parsed.detail = rec.detail.slice(0, PLUGIN_MAX_VIEW_TEXT)
      parsed.detailFormat = rec.detailFormat === 'markdown' ? 'markdown' : 'text'
    }
    if (Array.isArray(rec.accessories)) {
      const acc = sanitizePluginAccessories(rec.accessories)
      if (acc) parsed.accessories = acc
    }
    if (Array.isArray(rec.keywords)) {
      const kw = rec.keywords
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().slice(0, 30))
        .filter((s) => s !== '')
        .slice(0, 8)
      if (kw.length > 0) parsed.keywords = kw
    }
    out.push(parsed)
  }
  return out
}

export interface PluginListMeta {
  loading: boolean
  emptyMessage: string | null
}

export function parsePluginListMeta(raw: unknown): PluginListMeta {
  if (typeof raw !== 'object' || raw === null) return { loading: false, emptyMessage: null }
  const node = raw as Record<string, unknown>
  if (node.$t !== 'list') return { loading: false, emptyMessage: null }
  const empty = typeof node.emptyMessage === 'string' ? node.emptyMessage.trim().slice(0, 120) : ''
  return { loading: node.loading === true, emptyMessage: empty || null }
}

function sanitizeViewAction(a: unknown): PluginViewAction | null {
  return sanitizePluginItemAction(a)
}

function sanitizeViewListItem(rec: Record<string, unknown>): PluginViewListItem | null {
  if (typeof rec.title !== 'string') return null
  const title = rec.title.trim().slice(0, 120)
  if (!title) return null
  const rawActions = Array.isArray(rec.actions) ? rec.actions : []
  const actions: PluginViewAction[] = []
  for (const a of rawActions) {
    const action = sanitizeViewAction(a)
    if (action) actions.push(action)
    if (actions.length >= 10) break
  }
  const item: PluginViewListItem = { title, actions }
  if (typeof rec.subtitle === 'string') item.subtitle = rec.subtitle.trim().slice(0, 200)
  const icon = sanitizePluginListIcon(rec.icon)
  if (icon !== undefined) item.icon = icon
  const sec = sanitizePluginSection(rec.section)
  if (sec) item.section = sec
  if (typeof rec.detail === 'string') {
    item.detail = rec.detail.slice(0, PLUGIN_MAX_VIEW_TEXT)
    item.detailFormat = rec.detailFormat === 'markdown' ? 'markdown' : 'text'
  }
  if (Array.isArray(rec.accessories)) {
    const acc = sanitizePluginAccessories(rec.accessories)
    if (acc) item.accessories = acc
  }
  if (Array.isArray(rec.keywords)) {
    const kw = rec.keywords
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim().slice(0, 30))
      .filter((s) => s !== '')
      .slice(0, 8)
    if (kw.length > 0) item.keywords = kw
  }
  return item
}

/** 解析 React 视图树 → 条目列表（list 节点）或详情占位条目（detail 节点） */
export function parsePluginView(raw: unknown): PluginViewListItem[] {
  if (typeof raw !== 'object' || raw === null) return []
  const node = raw as Record<string, unknown>
  if (node.$t === 'detail') {
    const detail =
      typeof node.markdown === 'string'
        ? { text: node.markdown.slice(0, PLUGIN_MAX_VIEW_TEXT), format: 'markdown' as const }
        : typeof node.text === 'string'
          ? { text: node.text.slice(0, PLUGIN_MAX_VIEW_TEXT), format: 'text' as const }
          : null
    if (!detail) return []
    const actions: PluginViewAction[] = []
    const rawActions = Array.isArray(node.actions) ? node.actions : []
    for (const a of rawActions) {
      const action = sanitizeViewAction(a)
      if (action) actions.push(action)
      if (actions.length >= 10) break
    }
    return [{ title: '', detail: detail.text, detailFormat: detail.format, actions }]
  }
  if (node.$t !== 'list') return []
  const out: PluginViewListItem[] = []
  const pushItems = (rawItems: unknown): void => {
    if (!Array.isArray(rawItems) || out.length >= PLUGIN_MAX_VIEW_ITEMS) return
    for (const item of rawItems) {
      if (out.length >= PLUGIN_MAX_VIEW_ITEMS) return
      if (typeof item !== 'object' || item === null) continue
      const parsed = sanitizeViewListItem(item as Record<string, unknown>)
      if (parsed) out.push(parsed)
    }
  }
  if (Array.isArray(node.sections)) {
    for (const section of node.sections.slice(0, 20)) {
      if (typeof section !== 'object' || section === null) continue
      const title = sanitizePluginSection((section as PluginViewSection).title)
      const start = out.length
      pushItems((section as PluginViewSection).items)
      if (title) for (let i = start; i < out.length; i++) out[i]!.section = title
    }
  }
  pushItems(node.items)
  return out
}

// ─── 表单视图 ───

export type FormFieldType =
  'text' | 'textarea' | 'select' | 'checkbox' | 'date' | 'time' | 'password'

export interface FormField {
  key: string
  label: string
  type?: FormFieldType
  options?: string[]
  placeholder?: string
  initial?: string | boolean
}

export interface ParsedPluginForm {
  title?: string
  submitLabel?: string
  submitId: string
  fields: FormField[]
}

export const PLUGIN_MAX_FORM_FIELDS = 20
const FORM_FIELD_TYPES: ReadonlySet<string> = new Set([
  'text',
  'textarea',
  'select',
  'checkbox',
  'date',
  'time',
  'password'
])

export function parsePluginForm(raw: unknown): ParsedPluginForm | null {
  if (typeof raw !== 'object' || raw === null) return null
  const node = raw as Record<string, unknown>
  if (node.$t !== 'form') return null
  if (typeof node.submitId !== 'string' || node.submitId.trim() === '') return null
  if (!Array.isArray(node.fields)) return null
  const fields: FormField[] = []
  const seenKeys = new Set<string>()
  for (const item of node.fields.slice(0, PLUGIN_MAX_FORM_FIELDS)) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || rec.id.trim() === '') continue
    const key = rec.id.trim().slice(0, 40)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const label =
      typeof rec.label === 'string' && rec.label.trim() !== '' ? rec.label.trim().slice(0, 60) : key
    let type: FormFieldType =
      typeof rec.type === 'string' && FORM_FIELD_TYPES.has(rec.type)
        ? (rec.type as FormFieldType)
        : 'text'
    const field: FormField = { key, label, type }
    if (typeof rec.placeholder === 'string') field.placeholder = rec.placeholder.slice(0, 200)
    if (type === 'checkbox') {
      field.initial = rec.initial === true
    } else if (typeof rec.initial === 'string') {
      field.initial = rec.initial.slice(0, 2000)
    }
    if (type === 'select') {
      const options = Array.isArray(rec.options)
        ? rec.options
            .filter((o): o is string => typeof o === 'string' && o.trim() !== '')
            .map((o) => o.trim().slice(0, 100))
            .slice(0, 20)
        : []
      if (options.length === 0) {
        type = 'text'
        field.type = 'text'
      } else {
        field.options = options
      }
    }
    fields.push(field)
  }
  if (fields.length === 0) return null
  const form: ParsedPluginForm = { submitId: node.submitId.trim().slice(0, 64), fields }
  if (typeof node.title === 'string' && node.title.trim() !== '') {
    form.title = node.title.trim().slice(0, 120)
  }
  if (typeof node.submitLabel === 'string' && node.submitLabel.trim() !== '') {
    form.submitLabel = node.submitLabel.trim().slice(0, 60)
  }
  return form
}

// ─── 搜索条目 ───

export interface PluginSearchItem {
  title: string
  subtitle?: string
  icon?: string
  keywords?: string[]
  badge?: string
  action: PluginItemAction
}

export function sanitizePluginSearchItems(raw: unknown): PluginSearchItem[] {
  if (!Array.isArray(raw)) return []
  const out: PluginSearchItem[] = []
  for (const item of raw) {
    if (out.length >= PLUGIN_MAX_SEARCH_ITEMS) break
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.title !== 'string') continue
    const title = rec.title.trim().slice(0, 120)
    if (!title) continue
    const action = sanitizePluginItemAction(rec.action)
    if (!action) continue
    const entry: PluginSearchItem = { title, action }
    if (typeof rec.subtitle === 'string') entry.subtitle = rec.subtitle.trim().slice(0, 200)
    if (typeof rec.icon === 'string') entry.icon = rec.icon.trim().slice(0, 40)
    if (typeof rec.badge === 'string') entry.badge = rec.badge.trim().slice(0, 20)
    if (Array.isArray(rec.keywords)) {
      const keywords: string[] = []
      for (const k of rec.keywords) {
        if (typeof k !== 'string') continue
        const trimmed = k.trim().slice(0, 30)
        if (trimmed && !keywords.includes(trimmed)) keywords.push(trimmed)
        if (keywords.length >= PLUGIN_MAX_SEARCH_KEYWORDS) break
      }
      if (keywords.length > 0) entry.keywords = keywords
    }
    out.push(entry)
  }
  return out
}

export interface PluginSearchItemStored extends PluginSearchItem {
  pluginId: string
  pluginName: string
}

// ─── URL / HUD / Alert 清洗 ───

export const PLUGIN_MAX_OPENABLE_URL = 2048
const OPENABLE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function sanitizePluginOpenableUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > PLUGIN_MAX_OPENABLE_URL) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (!OPENABLE_PROTOCOLS.has(url.protocol)) return null
  if (url.protocol === 'mailto:' && url.href.slice('mailto:'.length).trim() === '') return null
  return url.href
}

export function sanitizePluginHudTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim().slice(0, PLUGIN_MAX_HUD_TITLE)
  return text || null
}

export const PLUGIN_MAX_ALERT_ACTIONS = 4

export type SanitizedAlertStyle = 'default' | 'cancel' | 'destructive'

export interface SanitizedAlertAction {
  id: string
  title: string
  style: SanitizedAlertStyle
}

export interface SanitizedAlert {
  title: string
  message: string
  actions: SanitizedAlertAction[]
}

export function sanitizeAlertRequest(raw: unknown): SanitizedAlert | null {
  if (typeof raw !== 'object' || raw === null) return null
  const rec = raw as Record<string, unknown>
  if (typeof rec.message !== 'string' || rec.message.trim() === '') return null
  const actions: SanitizedAlertAction[] = []
  const seen = new Set<string>()
  const styles = new Set(['default', 'cancel', 'destructive'])
  if (Array.isArray(rec.actions)) {
    for (const item of rec.actions) {
      if (actions.length >= PLUGIN_MAX_ALERT_ACTIONS) break
      if (typeof item !== 'object' || item === null) continue
      const a = item as Record<string, unknown>
      if (typeof a.id !== 'string' || a.id === '' || seen.has(a.id)) continue
      if (typeof a.title !== 'string' || a.title.trim() === '') continue
      seen.add(a.id)
      actions.push({
        id: a.id,
        title: a.title.slice(0, 80),
        style:
          typeof a.style === 'string' && styles.has(a.style)
            ? (a.style as SanitizedAlertStyle)
            : 'default'
      })
    }
  }
  return {
    title: typeof rec.title === 'string' ? rec.title.slice(0, 80) : '',
    message: rec.message.slice(0, 600),
    actions
  }
}

// ─── 版本比较 ───

export function parseSemver(raw: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(String(raw ?? '').trim())
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return a === b ? 0 : a.localeCompare(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! < pb[i]! ? -1 : 1
  }
  return 0
}
