/**
 * Leaf · 全局模块快捷键（默认 ⌘1-9 / Ctrl+1-9，G-02 起可改键）
 *
 * 来源：docs/IA.md「P3 全局快捷键直达」
 * - 9 模块顺序见 constants/modules.ts MODULES 数组
 * - 实际按键读 shortcuts.json（设置 → 快捷键），无配置时回退默认值
 *
 * 注意：
 * - 只在输入框（input / textarea / contentEditable）外触发
 * - 统一当前窗口内 router.push（v4：不再新开窗口）
 */

import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { MODULES } from '../constants/modules'
import { SHORTCUT_DEFS, type ShortcutMap } from '@shared/shortcut'

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return false
}

/** 只覆盖模块直达需要的子集：CmdOrCtrl/Alt/Shift + 单键 */
function eventMatches(e: KeyboardEvent, accelerator: string): boolean {
  if (!accelerator) return false
  const parts = accelerator.split('+').filter(Boolean)
  const rawKey = parts.pop()
  if (!rawKey) return false
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  const wantMetaOrCtrl = mods.has('cmdorctrl') || mods.has('command') || mods.has('cmd')
  const wantAlt = mods.has('alt') || mods.has('option')
  const wantShift = mods.has('shift')
  const wantSuper = mods.has('super')

  const isMac = navigator.platform.toLowerCase().includes('mac')
  const cmdOrCtrlPressed = isMac ? e.metaKey : e.ctrlKey
  if (cmdOrCtrlPressed !== wantMetaOrCtrl) return false
  // macOS 上显式 Super 与 Cmd 等价，不重复要求
  if (wantSuper && !e.metaKey) return false
  if (e.altKey !== wantAlt) return false
  if (e.shiftKey !== wantShift) return false

  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  const want = rawKey.length === 1 ? rawKey.toLowerCase() : rawKey
  return key === want
}

export function useModuleShortcuts(): void {
  const router = useRouter()
  let values: ShortcutMap = Object.fromEntries(
    SHORTCUT_DEFS.map((d) => [d.id, d.defaultAccelerator])
  )

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return
    for (let i = 0; i < 9; i += 1) {
      const id = `module-${i + 1}`
      if (!eventMatches(e, values[id] ?? '')) continue
      const m = MODULES[i]
      if (!m) return
      e.preventDefault()
      router.push(m.path)
      return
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
