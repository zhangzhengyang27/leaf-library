/**
 * Leaf × Frond · 启动器插件专用 preload
 *
 * 运行在 sandbox + contextIsolation 的插件窗口里，只通过 contextBridge 暴露
 * window.launcherApi。声明式列表（renderList）由本 preload 直接绘制到 DOM，
 * 插件拿不到 Node / Electron 能力，所有敏感动作走白名单 IPC（frond:plugapi:*）。
 */
import { contextBridge, ipcRenderer } from 'electron'

type HookType =
  | 'Enter'
  | 'Ready'
  | 'Leave'
  | 'Show'
  | 'Hide'
  | 'SubInputChange'
  | 'Action'
  | 'Callback'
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

// ─── 声明式列表宿主 DOM（与插件页面共享文档，但运行在隔离世界）───
interface ListItem {
  title?: string
  subtitle?: string
  detail?: string
  actions?: Array<{
    label?: string
    type?: string
    payload?: unknown
    hint?: string
  }>
}

let listRoot: HTMLElement | null = null
let inputEl: HTMLInputElement | null = null
let toastEl: HTMLElement | null = null
let currentItems: ListItem[] = []
const viewStack: ListItem[][] = []
let activeIndex = 0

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
    .__leaf_plugin_item { border: 1px solid #e4e4e7; background: #fff; border-radius: 10px; padding: 10px 12px;
      cursor: pointer; transition: background .12s, border-color .12s; }
    .__leaf_plugin_item:hover, .__leaf_plugin_item.is-active { background: #f4f4f5; border-color: #d4d4d8; }
    .__leaf_plugin_title { font-size: 13px; font-weight: 600; color: #18181b; word-break: break-all; }
    .__leaf_plugin_sub { font-size: 12px; color: #71717a; margin-top: 3px; word-break: break-all; }
    .__leaf_plugin_actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .__leaf_plugin_action { border: 1px solid #d4d4d8; background: #fff; border-radius: 7px; padding: 3px 9px;
      font-size: 11px; color: #3f3f46; cursor: pointer; }
    .__leaf_plugin_action:hover { background: #eef2ff; border-color: #a5b4fc; color: #4338ca; }
    .__leaf_plugin_empty { color: #a1a1aa; font-size: 12px; padding: 18px 4px; text-align: center; }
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
  // 清掉插件静态页面里的空 body 节点（声明式插件只放脚本）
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
  item: ListItem,
  action: ListItem['actions'] extends Array<infer A> | undefined ? A | undefined : never,
  itemIndex: number,
  actionIndex: number
): void {
  if (!action) {
    dispatch('Callback', { item, itemIndex })
    return
  }
  dispatch('Action', { item, action, itemIndex, actionIndex })
  if (action.type === 'callback') {
    dispatch('Callback', action.payload)
  } else if (action.type === 'copy' && typeof action.payload === 'string') {
    void launcherApi.copyText(action.payload)
  }
}

function renderCurrent(): void {
  ensureHost()
  if (!listRoot) return
  listRoot.textContent = ''
  if (currentItems.length === 0) {
    const empty = document.createElement('div')
    empty.className = '__leaf_plugin_empty'
    empty.textContent = '没有可显示的条目'
    listRoot.appendChild(empty)
    return
  }
  currentItems.forEach((item, itemIndex) => {
    const card = document.createElement('div')
    card.className = '__leaf_plugin_item' + (itemIndex === activeIndex ? ' is-active' : '')
    const title = document.createElement('div')
    title.className = '__leaf_plugin_title'
    title.textContent = item.title ?? ''
    card.appendChild(title)
    if (item.subtitle) {
      const sub = document.createElement('div')
      sub.className = '__leaf_plugin_sub'
      sub.textContent = item.subtitle
      card.appendChild(sub)
    }
    if (Array.isArray(item.actions) && item.actions.length > 0) {
      const actionsWrap = document.createElement('div')
      actionsWrap.className = '__leaf_plugin_actions'
      item.actions.forEach((action, actionIndex) => {
        const btn = document.createElement('button')
        btn.className = '__leaf_plugin_action'
        btn.textContent = action.label ?? action.type ?? '执行'
        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          activeIndex = itemIndex
          triggerAction(item, action, itemIndex, actionIndex)
        })
        actionsWrap.appendChild(btn)
      })
      card.appendChild(actionsWrap)
    }
    card.addEventListener('click', () => {
      activeIndex = itemIndex
      triggerAction(item, item.actions?.[0], itemIndex, 0)
    })
    listRoot!.appendChild(card)
  })
}

function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return ipcRenderer.invoke(channel, payload) as Promise<T>
}

const launcherApi = {
  getContext: () => invoke('frond:plugapi:getContext'),
  renderView: (view: { items?: ListItem[] } | ListItem[]) =>
    launcherApi.renderList(Array.isArray(view) ? view : (view?.items ?? []), {}),
  submitSearchItems: () => Promise.resolve({ ok: true }),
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
    currentItems = Array.isArray(items) ? (items as ListItem[]) : []
    if (opts?.push !== true) {
      // 重绘当前层：只重置高亮
    }
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  popView: () => {
    const prev = viewStack.pop()
    if (!prev) return Promise.resolve({ ok: false })
    currentItems = prev
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  clearList: () => {
    currentItems = []
    activeIndex = 0
    renderCurrent()
    return Promise.resolve({ ok: true })
  },
  preferences: {
    all: () => invoke<Record<string, string>>('frond:plugapi:listPreferences'),
    get: (name: string) => invoke<string | null>('frond:plugapi:getPreference', { name }),
    set: (name: string, value: unknown) =>
      invoke('frond:plugapi:setPreference', { name, value: String(value) })
  },
  schedule: {
    list: () => Promise.resolve([]),
    add: () => Promise.resolve({ ok: false, error: '定时任务将在后续阶段开放' }),
    remove: () => Promise.resolve({ ok: false })
  },
  fetch: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) =>
    invoke('frond:plugapi:fetch', { url, init })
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