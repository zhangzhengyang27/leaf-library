/**
 * Leaf × Frond · 命令别名服务
 *
 * 用户可为启动器/命令面板条目（稳定 commandKey）设置别名，搜索时别名与标题同等匹配。
 * 存储于应用域 app_pref_preferences（key 沿用旧 Frond 的 `aliases`，便于旧库导入直接生效）。
 */
import { prefRepository } from '../db/repos/PrefRepository'
import type { CommandAliasMap } from '@shared/frond/wire/launcher'

const ALIAS_KEY = 'aliases'
const MAX_ALIASES_PER_COMMAND = 8
const MAX_ALIAS_LENGTH = 40

interface PrefStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

function normalizeAlias(alias: string): string {
  return alias.trim().toLowerCase()
}

export class AliasService {
  constructor(private readonly store: PrefStore = prefRepository) {}

  getAll(): CommandAliasMap {
    const raw = this.store.get(ALIAS_KEY)
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      const out: CommandAliasMap = {}
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(value)) continue
        const aliases = value
          .filter((v): v is string => typeof v === 'string')
          .map(normalizeAlias)
          .filter(Boolean)
        if (aliases.length > 0) out[key] = [...new Set(aliases)]
      }
      return out
    } catch {
      return {}
    }
  }

  private writeAll(all: CommandAliasMap): void {
    this.store.set(ALIAS_KEY, JSON.stringify(all))
  }

  getForCommand(commandKey: string): string[] {
    return this.getAll()[commandKey] ?? []
  }

  set(commandKey: string, alias: string): boolean {
    const key = commandKey.trim()
    const normalized = normalizeAlias(alias)
    if (!key || key.length > 200) return false
    if (!normalized || normalized.length > MAX_ALIAS_LENGTH) return false
    const all = this.getAll()
    const list = all[key] ?? []
    if (list.includes(normalized)) return false
    if (list.length >= MAX_ALIASES_PER_COMMAND) return false
    all[key] = [...list, normalized]
    this.writeAll(all)
    return true
  }

  remove(commandKey: string, alias: string): boolean {
    const all = this.getAll()
    const list = all[commandKey]
    if (!list) return false
    const normalized = normalizeAlias(alias)
    const next = list.filter((a) => a !== normalized)
    if (next.length === list.length) return false
    if (next.length === 0) delete all[commandKey]
    else all[commandKey] = next
    this.writeAll(all)
    return true
  }
}

export const aliasService = new AliasService()
