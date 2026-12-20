/**
 * 启动器插件注册表（Frond 22 个内置插件的清单校验、启停、偏好与 KV）
 *
 * 与 Leaf 素材插件（PluginService，扫描 resources/plugins）完全隔离：
 * 根目录固定为 resources/frond-plugins，协议走 plugin://<id>/<file>。
 */
import { app } from 'electron'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join, resolve, sep } from 'path'
import { frondPreferencesService } from './FrondPreferencesService'
import type {
  FrondPluginCommand,
  FrondPluginListResult,
  FrondPluginManifest,
  FrondPluginPermission,
  InstalledFrondPlugin
} from '@shared/frond/wire/plugins'

export const FROND_PLUGIN_ROOT = 'frond-plugins'
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,64}$/i
const MAIN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.html$/
const PERMISSIONS = new Set<FrondPluginPermission>([
  'clipboard.read',
  'clipboard.write',
  'fs.open',
  'net',
  'ai.run',
  'notifications'
])
const DISABLED_KEY = 'frond.plugins.disabled'

interface PrefLike {
  getJson<T>(key: string, fallback: T): T
  setJson(key: string, value: unknown): void
  getAll(): Array<{ key: string; value: string }>
  delete(key: string): boolean
}

export class PluginRegistryService {
  private cache: FrondPluginListResult | null = null
  private readonly prefs: PrefLike

  constructor(rootOverride?: string, prefs?: PrefLike) {
    this.rootOverride = rootOverride
    this.prefs = prefs ?? frondPreferencesService
  }

  private readonly rootOverride?: string

  resolveRoot(): string {
    if (this.rootOverride) return this.rootOverride
    const candidates = app.isPackaged
      ? [join(process.resourcesPath, FROND_PLUGIN_ROOT)]
      : [
          join(app.getAppPath(), 'resources', FROND_PLUGIN_ROOT),
          join(process.cwd(), 'resources', FROND_PLUGIN_ROOT),
          join(__dirname, '..', '..', '..', 'resources', FROND_PLUGIN_ROOT),
          join(__dirname, '..', '..', 'resources', FROND_PLUGIN_ROOT)
        ]
    return candidates.find((p) => existsSync(p)) ?? candidates[0]!
  }

  private disabledIds(): Set<string> {
    const raw = this.prefs.getJson<unknown>(DISABLED_KEY, [])
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  }

  private saveDisabled(ids: Set<string>): void {
    this.prefs.setJson(DISABLED_KEY, Array.from(ids))
  }

  invalidate(): void {
    this.cache = null
  }

  scan(force = false): FrondPluginListResult {
    if (this.cache && !force) return this.decorate(this.cache)
    const rootDir = this.resolveRoot()
    const plugins: FrondPluginManifest[] = []
    const invalid: Array<{ dir: string; reason: string }> = []
    let dirs: string[] = []
    try {
      dirs = existsSync(rootDir)
        ? readdirSync(rootDir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => d.name)
            .sort()
        : []
    } catch {
      dirs = []
    }
    for (const dir of dirs) {
      const base = join(rootDir, dir)
      try {
        const raw = JSON.parse(readFileSync(join(base, 'plugin.json'), 'utf8')) as unknown
        const parsed = validateManifest(raw, dir)
        if (typeof parsed === 'string') {
          invalid.push({ dir, reason: parsed })
        } else {
          if (!existsSync(join(base, parsed.main))) {
            invalid.push({ dir, reason: `入口文件不存在：${parsed.main}` })
            continue
          }
          plugins.push(parsed)
        }
      } catch (e) {
        invalid.push({ dir, reason: `清单解析失败：${(e as Error).message}` })
      }
    }
    this.cache = { plugins: plugins as InstalledFrondPlugin[], invalid, rootDir }
    return this.decorate(this.cache)
  }

  private decorate(result: FrondPluginListResult): FrondPluginListResult {
    const disabled = this.disabledIds()
    return {
      rootDir: result.rootDir,
      invalid: result.invalid,
      plugins: result.plugins.map((p) => ({
        ...p,
        enabled: !disabled.has(p.id) && !p.invalidReason,
        rootDir: join(result.rootDir, p.id)
      }))
    }
  }

  list(force = false): FrondPluginListResult {
    return this.scan(force)
  }

  get(id: string): InstalledFrondPlugin | null {
    return this.list().plugins.find((p) => p.id === id) ?? null
  }

  setEnabled(id: string, enabled: boolean): boolean {
    const plugin = this.get(id)
    if (!plugin) return false
    const disabled = this.disabledIds()
    if (enabled) disabled.delete(id)
    else disabled.add(id)
    this.saveDisabled(disabled)
    return true
  }

  /** 解析 plugin://<id>/<relative> 到磁盘路径；不在清单/越界一律返回 null */
  resolveAsset(id: string, relative: string): string | null {
    const plugin = this.get(id)
    if (!plugin) return null
    const clean = relative.replace(/^\/+/, '').split(/[?#]/)[0] ?? ''
    if (!clean || clean.includes('..') || clean.includes('\\')) return null
    const root = resolve(plugin.rootDir)
    const target = resolve(root, clean)
    if (target !== root && !target.startsWith(root + sep)) return null
    if (!existsSync(target)) return null
    return target
  }

  getPreferences(id: string): Record<string, string> {
    const stored = this.prefs.getJson<Record<string, unknown>>(prefKey(id), {})
    const plugin = this.get(id)
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(stored ?? {})) {
      if (typeof v === 'string') out[k] = v
    }
    // 清单声明的默认值兜底（manifest preferences 未在类型里强约束，运行期按原始字段读取）
    const raw = this.rawManifest(id)
    if (raw && Array.isArray(raw.preferences)) {
      for (const p of raw.preferences as Array<Record<string, unknown>>) {
        if (typeof p?.name === 'string' && p.default !== undefined && out[p.name] === undefined) {
          out[p.name] = String(p.default)
        }
      }
    }
    void plugin
    return out
  }

  private rawManifest(id: string): Record<string, unknown> | null {
    const plugin = this.get(id)
    if (!plugin) return null
    try {
      return JSON.parse(readFileSync(join(plugin.rootDir, 'plugin.json'), 'utf8')) as Record<
        string,
        unknown
      >
    } catch {
      return null
    }
  }

  setPreference(id: string, name: string, value: string): boolean {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) return false
    if (!this.get(id)) return false
    const prefs = this.getPreferences(id)
    prefs[name] = value.slice(0, 10_000)
    this.prefs.setJson(prefKey(id), prefs)
    return true
  }

  kvGet(id: string, docId: string): unknown {
    return this.prefs.getJson<unknown>(kvKey(id, docId), null)
  }

  kvPut(id: string, docId: string, data: unknown): boolean {
    if (!this.get(id) || !safeDocId(docId)) return false
    this.prefs.setJson(kvKey(id, docId), data)
    return true
  }

  kvRemove(id: string, docId: string): boolean {
    if (!this.get(id) || !safeDocId(docId)) return false
    return this.prefs.delete(kvKey(id, docId))
  }

  kvList(id: string): string[] {
    const prefix = `frond.plugin.kv.${id}.`
    return this.prefs
      .getAll()
      .filter((r) => r.key.startsWith(prefix))
      .map((r) => r.key.slice(prefix.length))
  }
}

function prefKey(id: string): string {
  return `frond.plugin.pref.${id}`
}

function kvKey(id: string, docId: string): string {
  return `frond.plugin.kv.${id}.${docId}`
}

function safeDocId(docId: string): boolean {
  return /^[A-Za-z0-9_.-]{1,80}$/.test(docId)
}

export function validateManifest(raw: unknown, dirName: string): FrondPluginManifest | string {
  if (!raw || typeof raw !== 'object') return 'plugin.json 不是对象'
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id.trim() : ''
  if (!PLUGIN_ID_RE.test(id)) return '无效插件 id'
  if (id !== dirName) return `插件 id 与目录名不一致：${id} ≠ ${dirName}`
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name) return '缺少 name'
  const version = typeof o.version === 'string' ? o.version.trim() : '0.0.0'
  const description = typeof o.description === 'string' ? o.description : ''
  const main = typeof o.main === 'string' ? o.main.trim() : ''
  if (!MAIN_RE.test(main)) return 'main 必须是指向插件目录内 .html 的相对文件名'
  const commands: FrondPluginCommand[] = []
  if (Array.isArray(o.commands)) {
    for (const c of o.commands as Array<Record<string, unknown>>) {
      if (typeof c?.code !== 'string' || !c.code.trim()) continue
      commands.push({
        code: c.code.trim().slice(0, 80),
        title: typeof c.title === 'string' ? c.title.slice(0, 120) : c.code.trim(),
        description: typeof c.description === 'string' ? c.description.slice(0, 300) : undefined,
        mode: c.mode === 'action' ? 'action' : 'view'
      })
    }
  }
  const permissions: FrondPluginPermission[] = []
  if (Array.isArray(o.permissions)) {
    for (const p of o.permissions) {
      if (typeof p === 'string' && PERMISSIONS.has(p as FrondPluginPermission)) {
        permissions.push(p as FrondPluginPermission)
      }
    }
  }
  const enabled = true
  return {
    id,
    name,
    version,
    description,
    author: typeof o.author === 'string' ? o.author : undefined,
    main,
    commands,
    permissions,
    enabled
  } as FrondPluginManifest & { enabled: boolean }
}

export const pluginRegistryService = new PluginRegistryService()
