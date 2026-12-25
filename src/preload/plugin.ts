/**
 * Leaf × Frond · 启动器插件专用 preload
 *
 * 运行在 sandbox + contextIsolation 的插件窗口里，只通过 contextBridge 暴露
 * window.launcherApi。声明式 List / React 视图 / 表单由本 preload 直接绘制到 DOM，
 * 插件拿不到 Node / Electron 能力，所有敏感动作走白名单 IPC（frond:plugapi:*）。
 */
import { contextBridge, ipcRenderer } from 'electron'
import {
  parsePluginForm,
  parsePluginListMeta,
  parsePluginView,
  sanitizePluginListItems,
  type ParsedPluginForm,
  type PluginItemAction,
  type PluginListItem,
  type PluginViewNode
} from '../shared/frond/pluginProtocol'

type HookType =
  'Enter' | 'Ready' | 'Leave' | 'Show' | 'Hide' | 'SubInputChange' | 'Action' | 'Callback'
type HookCallback = (data: unknown) => void

const hooks = new Map<HookType, Set<HookCallback>>()

function on(type: HookType, cb: HookCallback): () => void {
  let set = hooks.get(type)
  if (!set) {
    set = new Set()
    hooks.set(type, set)
  }
  set.add(cb)
  return () => set?.delete(cb)
}

function dispatch(type: HookType, data: unknown): void {
  const set = hooks.get(type)
  if (!set) return
  for (const cb of set) {
    try {
      cb(data)
    } catch (err) {
      console.error('[launcherApi] hook error:', err)
    }
  }
}

let listRoot: HTMLElement | null = null
let inputEl: HTMLInputElement | null = null
let toastEl: HTMLElement | null = null
let currentItems: PluginListItem[] = []
const viewStack: PluginListItem[][] = []
let activeIndex = 0
let emptyMessage: string | null = null
let currentForm: ParsedPluginForm | null = null

function ensureStyle(): void {
  if (document.getElementById('__leaf-plugin-style')) return
  const style = document.createElement('style')
  style.id = '__leaf-plugin-style'
  style.textContent = `
    html, body { margin: 0; padding: 0; background: transparent; }
    body { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; color: #18181b; }
    #__leaf_plugin_host { padding: 14px 16px 20px; box-sizing: border-box; min-height: 100vh;
      background: #fafafa; display: flex; flex-direction: column; gap: 10px; }
    #__leaf_plugin_input { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 10px;
      border: 1px solid #e4e4e7; background: #fff; font-size: 13px; outline: none; }
    #__leaf_plugin_input:focus { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,.15); }
    .__leaf_plugin_list { display: flex; flex-direction: column; gap: 6px; }
    .__leaf_plugin_section { font-size: 11px; color: #71717a; padding: 6px 2px 0; font-weight: 600; }
    .__leaf_plugin_item { border: 1px solid #e4e4e7; background: #fff; border-radius: 10px; padding: 10px 12px;
      cursor: pointer; transition: background .12s, border-color .12s; }
    .__leaf_plugin_item:hover, .__leaf_plugin_item.is-active { background: #f4f4f5; border-color: #d4d4d8; }
    .__leaf_plugin_title { font-size: 13px; font-weight: 600; color: #18181b; word-break: break-all; }
    .__leaf_plugin_sub { font-size: 12px; color: #71717a; margin-top: 3px; word-break: break-all; }
    .__leaf_plugin_acc { font-size: 11px; color: #52525b; margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap; }
    .__leaf_plugin_tag { border: 1px solid #d4d4d8; border-radius: 5px; padding: 0 5px; }
    .__leaf_plugin_actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .__leaf_plugin_action { border: 1px solid #d4d4d8; background: #fff; border-radius: 7px; padding: 3px 9px;
      font-size: 11px; color: #3f3f46; cursor: pointer; }
    .__leaf_plugin_action:hover { background: #eef2ff; border-color: #a5b4fc; color: #4338ca; }
    .__leaf_plugin_detail { border: 1px solid #e4e4e7; background: #fff; border-radius: 10px; padding: 10px 12px;
      font-size: 12px; line-height: 1.6; color: #3f3f46; white-space: pre-wrap; word-break: break-word; }
    .__leaf_plugin_empty { color: #a1a1aa; font-size: 12px; padding: 18px 4px; text-align: center; }
    .__leaf_plugin_form { border: 1px solid #e4e4e7; background: #fff; border-radius: 10px; padding: 14px; }
    .__leaf_plugin_form_title { font-size: 14px; font-weight: 600; margin-bottom: 10px; }
    .__leaf_plugin_field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; font-size: 12px; color: #3f3f46; }
    .__leaf_plugin_field input[type=text], .__leaf_plugin_field input[type=password],
    .__leaf_plugin_field input[type=date], .__leaf_plugin_field input[type=time],
    .__leaf_plugin_field textarea, .__leaf_plugin_field select {
      width: 100%; box-sizing: border-box; padding: 7px 9px; border-radius: 8px; border: 1px solid #d4d4d8;
      background: #fff; font-size: 13px; color: #18181b; font-family: inherit; }
    .__leaf_plugin_field textarea { min-height: 70px; resize: vertical; }
    .__leaf_plugin_check { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #3f3f46; margin-bottom: 10px; }
    .__leaf_plugin_submit { border: none; border-radius: 8px; padding: 8px 16px; background: #4f46e5; color: #fff;
      font-size: 13px; font-weight: 500; cursor: pointer; }
    .__leaf_plugin_submit:hover { background: #4338ca; }
    #__leaf_plugin_toast { position: fixed; right: 16px; bottom: 14px; padding: 6px 12px; border-radius: 8px;
      background: rgba(24,24,27,.9); color: #fff; font-size: 12px; opacity: 0; transition: opacity .2s;
      pointer-events: none; }
    #__leaf_plugin_toast.is-show { opacity: 1; }
  `
  document.head.appendChild(style)
}

function showToast(text: string): void {
  if (!toastEl) return
  toastEl.textContent = text
  toastEl.classList.add('is-show')
  window.setTimeout(() => toastEl?.classList.remove('is-show'), 1600)
}

function ensureHost(): void {
  if (listRoot) return
  ensureStyle()
  const host = document.createElement('div')
  host.id = '__leaf_plugin_host'
  inputEl = document.createElement('input')
  inputEl.id = '__leaf_plugin_input'
  inputEl.style.display = 'none'
  inputEl.addEventListener('input', () => {
    dispatch('SubInputChange', { text: inputEl?.value ?? '' })
  })
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const item = currentItems[activeIndex]
      const action = item?.actions?.[0]
      if (item) triggerAction(item, action, activeIndex, 0)
    } else if (e.key === 'ArrowDown') {
      activeIndex = Math.min(activeIndex + 1, Math.max(0, currentItems.length - 1))
      renderCurrent()
    } else if (e.key === 'ArrowUp') {
      activeIndex = Math.max(activeIndex - 1, 0)
      renderCurrent()
    }
  })
  listRoot = document.createElement('div')
  listRoot.className = '__leaf_plugin_list'
  host.appendChild(inputEl)
  host.appendChild(listRoot)
  document.body.appendChild(host)
  toastEl = document.createElement('div')
  toastEl.id = '__leaf_plugin_toast'
  document.body.appendChild(toastEl)
}

function triggerAction(
  item: PluginListItem,
  action: PluginItemAction | undefined,
  itemIndex: number,
  actionIndex: number
): void {
  if (!action) {
    dispatch('Callback', { item, itemIndex })
    return
  }
  dispatch('Action', { item, action, itemIndex, actionIndex })
  if (action.type === 'callback') {
    if (action.callbackId) {
      dispatch('Callback', { id: action.callbackId, payload: action.payload, item })
    } else {
      dispatch('Callback', action.payload)
    }
  } else if (action.type === 'copy' && typeof action.payload === 'string') {
    void launcherApi.copyText(action.payload)
  } else if (action.type === 'open' && typeof action.payload === 'string') {
    if (/^(https?:|mailto:)/i.test(action.payload)) void launcherApi.openUrl(action.payload)
    else void launcherApi.openPath(action.payload)
  }
}

function actionButtons(item: PluginListItem, itemIndex: number, parent: HTMLElement): void {
  if (!Array.isArray(item.actions) || item.actions.length === 0) return
  const actionsWrap = document.createElement('div')
  actionsWrap.className = '__leaf_plugin_actions'
  item.actions.forEach((action, actionIndex) => {
    const btn = document.createElement('button')
    btn.className = '__leaf_plugin_action'
    btn.textContent = action.hint
      ? `${action.label}（${action.hint}）`
      : action.label || action.type || '执行'
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      activeIndex = itemIndex
      triggerAction(item, action, itemIndex, actionIndex)
    })
    actionsWrap.appendChild(btn)
  })
  parent.appendChild(actionsWrap)
}

function renderDetail(text: string): HTMLElement {
  const detail = document.createElement('div')
  detail.className = '__leaf_plugin_detail'
  detail.textContent = text
  return detail
}

function renderCurrent(): void {
  ensureHost()
  if (!listRoot) return
  listRoot.textContent = ''
  if (currentForm) {
    renderForm(currentForm)
    return
  }
  if (currentItems.length === 0) {
    const empty = document.createElement('div')
    empty.className = '__leaf_plugin_empty'
    empty.textContent = emptyMessage ?? '没有可显示的条目'
    listRoot.appendChild(empty)
    return
  }
  let lastSection: string | undefined
  currentItems.forEach((item, itemIndex) => {
    if (item.section && item.section !== lastSection) {
      const head = document.createElement('div')
      head.className = '__leaf_plugin_section'
      head.textContent = item.section
      listRoot!.appendChild(head)
    }
    lastSection = item.section
    const detailOnly = itemIndex === 0 && !item.title && item.detail
    if (detailOnly) {
      listRoot!.appendChild(renderDetail(item.detail!))
      actionButtons(item, itemIndex, listRoot!)
      return
    }
    const card = document.createElement('div')
    card.className = '__leaf_plugin_item' + (itemIndex === activeIndex ? ' is-active' : '')
    const title = document.createElement('div')
    title.className = '__leaf_plugin_title'
    title.textContent = item.title
    card.appendChild(title)
    if (item.subtitle) {
      const sub = document.createElement('div')
      sub.className = '__leaf_plugin_sub'
      sub.textContent = item.subtitle
      card.appendChild(sub)
    }
    if (Array.isArray(item.accessories) && item.accessories.length > 0) {
      const acc = document.createElement('div')
      acc.className = '__leaf_plugin_acc'
      for (const a of item.accessories) {
        const span = document.createElement('span')
        span.className = '__leaf_plugin_tag'
        span.textContent = typeof a === 'string' ? a : a.tag
        acc.appendChild(span)
      }
      card.appendChild(acc)
    }
    actionButtons(item, itemIndex, card)
    card.addEventListener('click', () => {
      activeIndex = itemIndex
      triggerAction(item, item.actions?.[0], itemIndex, 0)
    })
    listRoot!.appendChild(card)
    if (itemIndex === activeIndex && item.detail) {
      listRoot!.appendChild(renderDetail(item.detail))
    }
  })
}

function renderForm(form: ParsedPluginForm): void {
  if (!listRoot) return
  const wrap = document.createElement('form')
  wrap.className = '__leaf_plugin_form'
  if (form.title) {
    const title = document.createElement('div')
    title.className = '__leaf_plugin_form_title'
    title.textContent = form.title
    wrap.appendChild(title)
  }
  const controls = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>()
  for (const field of form.fields) {
    if (field.type === 'checkbox') {
      const label = document.createElement('label')
      label.className = '__leaf_plugin_check'
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = field.initial === true
      const text = document.createElement('span')
      text.textContent = field.label
      label.appendChild(checkbox)
      label.appendChild(text)
      wrap.appendChild(label)
      controls.set(field.key, checkbox)
      continue
    }
    const row = document.createElement('label')
    row.className = '__leaf_plugin_field'
    const labelText = document.createElement('span')
    labelText.textContent = field.label
    row.appendChild(labelText)
    let control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    if (field.type === 'textarea') {
      const ta = document.createElement('textarea')
      ta.placeholder = field.placeholder ?? ''
      ta.value = typeof field.initial === 'string' ? field.initial : ''
      control = ta
    } else if (field.type === 'select') {
      const sel = document.createElement('select')
      for (const opt of field.options ?? []) {
        const o = document.createElement('option')
        o.value = opt
        o.textContent = opt
        sel.appendChild(o)
      }
      if (typeof field.initial === 'string') sel.value = field.initial
      control = sel
    } else {
      const input = document.createElement('input')
      input.type =
        field.type === 'password'
          ? 'password'
          : field.type === 'date'
            ? 'date'
            : field.type === 'time'
              ? 'time'
              : 'text'
      input.placeholder = field.placeholder ?? ''
      input.value = typeof field.initial === 'string' ? field.initial : ''
      control = input
    }
    row.appendChild(control)
    wrap.appendChild(row)
    controls.set(field.key, control)
  }
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = '__leaf_plugin_submit'
  submit.textContent = form.submitLabel ?? '提交'
  wrap.appendChild(submit)
  wrap.addEventListener('submit', (e) => {
    e.preventDefault()
    const values: Record<string, string | boolean> = {}
    for (const field of form.fields) {
      const control = controls.get(field.key)
      if (!control) continue
      values[field.key] =
        field.type === 'checkbox' ? (control as HTMLInputElement).checked : control.value
    }
    dispatch('Callback', { id: form.submitId, payload: values })
  })
  listRoot.textContent = ''
  listRoot.appendChild(wrap)
}

function applyView(view: unknown): void {
  ensureHost()
  const form = parsePluginForm(view)
  if (form) {
    currentForm = form
    currentItems = []
    emptyMessage = null
    renderCurrent()
    return
  }
  if (view && typeof view === 'object' && (view as { $t?: unknown }).$t) {
    const node = view as PluginViewNode
    const meta = parsePluginListMeta(node)
    currentForm = null
    emptyMessage = meta.emptyMessage
    currentItems = parsePluginView(node)
    activeIndex = 0
    renderCurrent()
    return
  }
  const fallback =
    view && typeof view === 'object' && Array.isArray((view as { items?: unknown }).items)
      ? (view as { items: unknown }).items
      : view
  void launcherApi.renderList(fallback, {})
}

function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return (
    payload === undefined ? ipcRenderer.invoke(channel) : ipcRenderer.invoke(channel, payload)
  ) as Promise<T>
}

const launcherApi = {
  getContext: () => invoke('frond:plugapi:getContext'),
  renderView: (view: unknown) => {
    applyView(view)
    return Promise.resolve({ ok: true })
  },
  submitSearchItems: (items: unknown[]) => invoke('frond:plugapi:submitSearchItems', { items }),
  setExpandHeight: () => Promise.resolve({ ok: true }),
  setSubInput: (placeholder: string) => {
    ensureHost()
    if (inputEl) {
      inputEl.style.display = 'block'
      inputEl.placeholder = String(placeholder || '')
      inputEl.focus()
    }
    return Promise.resolve({ ok: true })
  },
  notify: (body: string) => invoke('frond:plugapi:notify', { body }),
  showHud: (title: string) => {
    ensureHost()
    showToast(String(title || ''))
    return Promise.resolve({ ok: true })
  },
  copyText: async (text: string) => {
    const res = await invoke<{ ok?: boolean }>('frond:plugapi:copyText', { text })
    ensureHost()
    showToast('已复制')
    return res
  },
  readText: () => invoke<string>('frond:plugapi:readText'),
  openPath: (path: string) => invoke('frond:plugapi:openPath', { path }),
  openUrl: (url: string) => invoke('frond:plugapi:openUrl', { url }),
  alert: (input: { title?: string; message: string; actions?: unknown[] }) =>
    invoke('frond:plugapi:alert', input),
  detach: () => Promise.resolve({ ok: true }),
  close: () => invoke('frond:plugapi:close'),
  onEnter: (cb: HookCallback) => on('Enter', cb),
  onReady: (cb: HookCallback) => on('Ready', cb),
  onLeave: (cb: HookCallback) => on('Leave', cb),
  onShow: (cb: HookCallback) => on('Show', cb),
  onHide: (cb: HookCallback) => on('Hide', cb),
  onSubInputChange: (cb: HookCallback) => on('SubInputChange', cb),
  onCallback: (cb: HookCallback) => on('Callback', cb),
  onAction: (cb: HookCallback) => on('Action', cb),
  db: {
    put: (id: string, data: unknown) => invoke('frond:plugapi:dbPut', { id, data }),
    get: (id: string) => invoke('frond:plugapi:dbGet', { id }),
    remove: (id: string) => invoke('frond:plugapi:dbRemove', { id }),
    list: () => invoke('frond:plugapi:dbList')
  },
  renderList: (items: unknown, opts?: { push?: boolean; id?: string }) => {
    ensureHost()
    if (opts?.push === true) viewStack.push(currentItems)
    currentForm = null
    emptyMessage = null
    currentItems = sanitizePluginListItems(items)
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  popView: () => {
    const prev = viewStack.pop()
    if (!prev) return Promise.resolve({ ok: false })
    currentForm = null
    currentItems = prev
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  clearList: () => {
    currentForm = null
    currentItems = []
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  preferences: {
    all: () =>
      invoke<{ ok: boolean; values?: Record<string, string | boolean> }>(
        'frond:plugapi:listPreferences'
      ),
    get: (name: string) =>
      invoke<{ ok: boolean; value?: string | boolean; error?: string }>(
        'frond:plugapi:getPreference',
        { name }
      ),
    set: (name: string, value: unknown) =>
      invoke<{ ok: boolean; error?: string }>('frond:plugapi:setPreference', { name, value })
  },
  schedule: {
    list: () => invoke('frond:plugapi:scheduleList'),
    add: (task: {
      label?: string
      cron: string
      cmd: string
      arguments?: Record<string, string>
    }) => invoke('frond:plugapi:scheduleAdd', task),
    remove: (id: string) => invoke('frond:plugapi:scheduleRemove', { id })
  },
  fetch: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string }
  ) => invoke('frond:plugapi:fetch', { url, init })
}

contextBridge.exposeInMainWorld('launcherApi', launcherApi)
contextBridge.exposeInMainWorld('frondPluginHooks', {
  emit: (type: HookType, data: unknown): void => dispatch(type, data)
})

ipcRenderer.on('frond:plugin:hook', (_e, payload: { type: HookType; data: unknown }) => {
  if (payload && typeof payload.type === 'string') dispatch(payload.type, payload.data)
})
ipcRenderer.on('frond:plugin:subInput', (_e, placeholder: string) => {
  void launcherApi.setSubInput(placeholder)
})
