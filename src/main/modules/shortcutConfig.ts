/**
 * G-02：可配置快捷键的持久化（userData/shortcuts.json）。
 *
 * 读写都走纯函数，测试直接传临时文件路径；主进程只维护一份内存缓存，
 * 改键后由 appMenu 注册的回调重建菜单。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  SHORTCUT_DEFS,
  validateShortcutMap,
  type ShortcutMap,
  type ShortcutValidation
} from '../../shared/shortcut'

let cache: ShortcutMap | null = null
let cachePath = ''
const listeners = new Set<() => void>()

export function defaultShortcutMap(): ShortcutMap {
  const out: ShortcutMap = {}
  for (const def of SHORTCUT_DEFS) out[def.id] = def.defaultAccelerator
  return out
}

/** 读配置；文件损坏/字段非法时回退默认值，不让坏文件把菜单打挂 */
export function readShortcutConfig(file: string): ShortcutMap {
  try {
    if (!existsSync(file)) return defaultShortcutMap()
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    const checked = validateShortcutMap(parsed)
    // 有冲突的旧文件也照读（冲突项保留），仅非法按键回默认
    if (checked.error) return defaultShortcutMap()
    return checked.values
  } catch {
    return defaultShortcutMap()
  }
}

export function writeShortcutConfig(file: string, values: ShortcutMap): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(values, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}

export function initShortcutConfig(file: string): ShortcutMap {
  cachePath = file
  cache = readShortcutConfig(file)
  return cache
}

export function getShortcutMap(): ShortcutMap {
  if (!cache) cache = defaultShortcutMap()
  return { ...cache }
}

export function shortcutAccelerator(id: string): string | undefined {
  const value = getShortcutMap()[id]
  return value || undefined
}

/** 保存并广播；渲染层传进来的值先做完整校验 */
export function setShortcutMap(input: unknown): ShortcutValidation {
  const checked = validateShortcutMap(input)
  if (!checked.ok) return checked
  cache = checked.values
  if (cachePath) writeShortcutConfig(cachePath, cache)
  for (const fn of listeners) fn()
  return checked
}

export function resetShortcutMap(): ShortcutMap {
  cache = defaultShortcutMap()
  if (cachePath) writeShortcutConfig(cachePath, cache)
  for (const fn of listeners) fn()
  return { ...cache }
}

export function onShortcutConfigChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 导出用：只带值与版本，导入时按当前定义过滤 */
export function shortcutConfigSnapshot(): { version: 1; values: ShortcutMap } {
  return { version: 1, values: getShortcutMap() }
}
