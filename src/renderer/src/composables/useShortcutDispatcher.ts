/**
 * 应用内可改快捷键分发（G-02 扩容：131 项）。
 *
 * 分工：
 * - 原生菜单项（NATIVE_MENU_SHORTCUT_IDS）由 appMenu 的 accelerator 直接触发主进程菜单；
 * - `module-1..9` 由 useModuleShortcuts 负责；`launcher` 由主进程 globalShortcut 负责；
 * - 其余导航 / 工具 / 素材 / 设置页签动作在本模块监听 keydown 并执行。
 */
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { SHORTCUT_DEFS, eventMatchesAccelerator, type ShortcutMap } from '@shared/shortcut'

const NATIVE_MENU_SHORTCUT_IDS = new Set<string>([
  'open-settings',
  'import-folder',
  'import-files',
  'bookmark',
  'new-smart',
  'batch-rename',
  'convert-webp',
  'export-selected',
  'remove-selected',
  'remove-all',
  'lock',
  'focus-search',
  'command-palette',
  'duplicates',
  'selection-mode',
  'organize-rating-1',
  'organize-rating-2',
  'organize-rating-3',
  'organize-rating-4',
  'organize-rating-5',
  'organize-rating-0',
  'organize-tag-add',
  'organize-tag-copy',
  'organize-tag-paste',
  'organize-tag-clear',
  'organize-folder-add',
  'open-tags',
  'layout-next',
  'map',
  'toggle-theme'
])

const ROUTE_BY_ID: Record<string, string> = {
  'go-photos': '/photos',
  'go-tags': '/tags',
  'go-tools': '/tools',
  'go-stats': '/stats',
  'go-settings': '/settings',
  'go-help': '/help',
  'go-about': '/about',
  'go-snippets': '/snippets',
  'go-pomodoro': '/pomodoro',
  'go-notes': '/notes',
  'go-ai': '/ai',
  'go-reminders': '/reminders',
  'go-calendar': '/calendar'
}

/** 由 LibraryCommandPalette 按 id 执行的命令类快捷键（视图 / 布局 / 工具 / 弹窗） */
const PALETTE_COMMAND_PREFIXES = ['tool-', 'view-', 'layout-']
const PALETTE_COMMAND_IDS = new Set(['toggle-shuffle', 'open-actions', 'copy-latest-shot'])

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

function dispatchPaletteCommand(id: string): void {
  window.dispatchEvent(new CustomEvent('leaf:run-command', { detail: id }))
}

export function runRendererShortcut(id: string, router: ReturnType<typeof useRouter>): boolean {
  const inPhotos = (fn: () => void): void => {
    void (async () => {
      if (router.currentRoute.value.path !== '/photos') await router.push('/photos')
      // 等 photos 视图挂载并完成 photoIndexLifecycle 的监听绑定
      window.setTimeout(fn, 60)
    })()
  }

  if (
    PALETTE_COMMAND_PREFIXES.some((prefix) => id.startsWith(prefix)) ||
    PALETTE_COMMAND_IDS.has(id)
  ) {
    dispatchPaletteCommand(id)
    return true
  }
  if (id === 'favorite-selected' || id === 'photo-toggle-favorite') {
    inPhotos(() => window.dispatchEvent(new CustomEvent('leaf:toggle-favorite-selected')))
    return true
  }
  if (id === 'ai-summary-selected') {
    inPhotos(() => window.dispatchEvent(new CustomEvent('leaf:ai-batch-summary')))
    return true
  }
  if (id === 'photo-delete') {
    inPhotos(() => window.dispatchEvent(new CustomEvent('leaf:delete-selected')))
    return true
  }
  if (id.startsWith('photo-')) {
    inPhotos(() => window.dispatchEvent(new CustomEvent('leaf:photo-shortcut', { detail: id })))
    return true
  }
  if (id.startsWith('settings-')) {
    void router.push({
      path: '/settings',
      query: { tab: id.slice('settings-'.length) }
    })
    return true
  }
  const route = ROUTE_BY_ID[id]
  if (route) {
    void router.push(route)
    return true
  }
  switch (id) {
    case 'open-mini-browser':
      void window.api.miniBrowser.open()
      return true
    case 'open-plugins':
      window.dispatchEvent(new CustomEvent('leaf:open-plugins'))
      return true
    case 'open-focus-shield':
      void window.api.frond.shield.show()
      return true
    case 'focus-main-window':
      void window.api.frond.launcher.focusMain()
      return true
    default:
      return false
  }
}

export function useShortcutDispatcher(): void {
  const router = useRouter()
  let values: ShortcutMap = Object.fromEntries(
    SHORTCUT_DEFS.map((d) => [d.id, d.defaultAccelerator])
  )

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.isComposing || e.repeat) return
    if (isTypingTarget(e.target)) return
    const isMac = navigator.platform.toLowerCase().includes('mac')
    for (const def of SHORTCUT_DEFS) {
      const id = def.id
      if (NATIVE_MENU_SHORTCUT_IDS.has(id) || id === 'launcher' || id.startsWith('module-')) {
        continue
      }
      const accel = values[id] ?? ''
      if (!accel) continue
      if (!eventMatchesAccelerator(e, accel, isMac)) continue
      if (runRendererShortcut(id, router)) {
        e.preventDefault()
        return
      }
    }
  }

  let unsubscribe: (() => void) | null = null
  const refresh = (): void => {
    void window.api.shortcuts
      .getConfig()
      .then((cfg) => {
        values = cfg.values
      })
      .catch(() => {})
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    refresh()
    unsubscribe = window.api.shortcuts.onChanged(refresh)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown)
    unsubscribe?.()
    unsubscribe = null
  })
}
