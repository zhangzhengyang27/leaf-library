/**
 * Leaf × Frond · 启动器插件注册表
 *
 * 职责：
 * - 用户数据目录 `userData/launcher-plugins` 为安装根；首次启动/升级时把
 *   `resources/frond-plugins` 的内置插件播种/更新到该目录（保留启停状态）
 * - 清单严格校验（权限白名单、命令参数、偏好声明、上下文动作、React/搜索标记）
 * - 本地目录导入（原子落盘）、卸载、启停、审计日志
 * - 开发插件目录登记（原地加载，不复制）
 * - 偏好声明读写（类型校验 + 默认值）、插件 KV、搜索条目索引、上下文动作列举
 */
import { app } from 'electron'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { join, resolve, sep } from 'path'
import { frondPreferencesService } from './FrondPreferencesService'
import {
  compareSemver,
  isPluginPermission,
  sanitizePluginArguments,
  sanitizePluginCommandMode,
  sanitizePluginContextActions,
  sanitizePluginPreferences,
  sanitizePluginSearchItems,
  type PluginCommandMode,
  type PluginContextActionDef,
  type PluginSearchItem,
  type PluginSearchItemStored
} from '@shared/frond/pluginProtocol'
import type {
  FrondPluginAuditEntry,
  FrondPluginCommand,
  FrondPluginInstallMeta,
  FrondPluginInstallResult,
  FrondPluginListResult,
  FrondPluginManifest,
  FrondPluginOrigin,
  FrondPluginPermission,
  InstalledFrondPlugin
} from '@shared/frond/wire/plugins'

export const FROND_PLUGIN_ROOT = 'frond-plugins'
const USER_PLUGIN_DIR = 'launcher-plugins'
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,64}$/i
const MAIN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.html$/
const DISABLED_KEY = 'frond.plugins.disabled'
const DEV_DIRS_KEY = 'frond.plugins.dev'
const SEARCH_KEY_PREFIX = 'frond.plugin.search.'
const MAX_DEV_SERVER_URL = 200

interface PrefLike {
  getJson<T>(key: string, fallback: T): T
  setJson(key: string, value: unknown): void
  getAll(): Array<{ key: string; value: string }>
  delete(key: string): boolean
}

interface InstalledIndex {
  records: Record<string, FrondPluginInstallMeta & { version?: string }>
  seeded: Record<string, string>
}

function emptyIndex(): InstalledIndex {
  return { records: {}, seeded: {} }
}

function isSafeDevServer(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > MAX_DEV_SERVER_URL) return false
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:') return false
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return false
    return url.pathname === '/' || url.pathname === ''
  } catch {
    return false
  }
}

function safePrefValueAllowed(
  decl: NonNullable<FrondPluginManifest['preferences']>[number],
  value: unknown
): string | boolean | null {
  if (decl.type === 'checkbox') {
    if (typeof value === 'boolean') return value
    if (value === 'true') return true
    if (value === 'false') return false
    return null
  }
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null
  if (text === null) return null
  if (decl.type === 'select') {
    return decl.options?.includes(text) ? text : null
  }
  return text.slice(0, 10_000)
}

export class PluginRegistryService {
  private cache: FrondPluginListResult | null = null
  private readonly prefs: PrefLike
  private readonly rootOverride?: string
  private readonly userRootOverride?: string

  constructor(rootOverride?: string, prefs?: PrefLike, userRootOverride?: string) {
    this.rootOverride = rootOverride
    this.prefs = prefs ?? frondPreferencesService
    this.userRootOverride = userRootOverride
  }

  private get legacyMode(): boolean {
    return this.rootOverride !== undefined
  }

  /** 随包分发的内置插件源目录（只读） */
  resolveBundledRoot(): string {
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

  /** 当前活动插件安装根（旧模式=rootOverride；管理模式=userData/launcher-plugins） */
  resolveRoot(): string {
    if (this.rootOverride) return this.rootOverride
    if (this.userRootOverride) return this.userRootOverride
    return join(app.getPath('userData'), USER_PLUGIN_DIR)
  }

  private indexPath(): string {
    return join(this.resolveRoot(), '.installed.json')
  }

  private readIndex(): InstalledIndex {
    try {
      const raw = JSON.parse(readFileSync(this.indexPath(), 'utf8')) as Partial<InstalledIndex>
      return {
        records: raw?.records && typeof raw.records === 'object' ? raw.records : {},
        seeded: raw?.seeded && typeof raw.seeded === 'object' ? raw.seeded : {}
      }
    } catch {
      return emptyIndex()
    }
  }

  private writeIndex(index: InstalledIndex): void {
    const root = this.resolveRoot()
    if (!existsSync(root)) mkdirSync(root, { recursive: true })
    writeFileSync(this.indexPath(), JSON.stringify(index, null, 2), 'utf8')
  }

  private audit(entry: Omit<FrondPluginAuditEntry, 'at'>): void {
    try {
      const root = this.resolveRoot()
      if (!existsSync(root)) mkdirSync(root, { recursive: true })
      appendFileSync(
        join(root, 'audit.jsonl'),
        JSON.stringify({ at: Date.now(), ...entry }) + '\n',
        'utf8'
      )
    } catch {
      /* 审计写失败不影响主流程 */
    }
  }

  private disabledIds(): Set<string> {
    const raw = this.prefs.getJson<unknown>(DISABLED_KEY, [])
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  }

  private saveDisabled(ids: Set<string>): void {
    this.prefs.setJson(DISABLED_KEY, Array.from(ids))
  }

  private devDirs(): Record<string, string> {
    const raw = this.prefs.getJson<Record<string, unknown>>(DEV_DIRS_KEY, {})
    const out: Record<string, string> = {}
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (PLUGIN_ID_RE.test(k) && typeof v === 'string' && v) out[k] = v
      }
    }
    return out
  }

  private saveDevDirs(map: Record<string, string>): void {
    this.prefs.setJson(DEV_DIRS_KEY, map)
  }

  invalidate(): void {
    this.cache = null
  }

  /**
   * 首次播种 + 版本升级：内置插件写入用户目录。
   * - 已安装且版本 >= 内置：保留用户版本（不回退）
   * - 已安装且内置更新：覆盖更新，保留启停/偏好/KV
   * - 从未播种过（seeded 无记录）：首次安装并记录
   * - 曾被播种但用户已卸载（seeded 有记录但目录不存在）：尊重卸载，不复活
   */
  private syncBuiltinPlugins(): void {
    if (this.legacyMode) return
    const bundledRoot = this.resolveBundledRoot()
    if (!existsSync(bundledRoot)) return
    const userRoot = this.resolveRoot()
    if (!existsSync(userRoot)) mkdirSync(userRoot, { recursive: true })
    const index = this.readIndex()
    let changed = false
    let dirs: string[] = []
    try {
      dirs = readdirSync(bundledRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => d.name)
    } catch {
      return
    }
    for (const dir of dirs) {
      const src = join(bundledRoot, dir)
      let manifest: FrondPluginManifest
      try {
        const raw = JSON.parse(readFileSync(join(src, 'plugin.json'), 'utf8')) as unknown
        const parsed = validateManifest(raw, dir)
        if (typeof parsed === 'string') continue
        if (!existsSync(join(src, parsed.main))) continue
        manifest = parsed
      } catch {
        continue
      }
      const target = join(userRoot, manifest.id)
      const existing = existsSync(target) ? readInstalledManifest(target, manifest.id) : null
      if (existing) {
        if (compareSemver(manifest.version, existing.version) > 0) {
          try {
            replaceDirAtomically(src, userRoot, manifest.id)
            index.records[manifest.id] = {
              ...(index.records[manifest.id] ?? {
                origin: 'builtin' as const,
                installedAt: Date.now()
              }),
              origin: index.records[manifest.id]?.origin ?? 'builtin',
              updatedAt: Date.now(),
              version: manifest.version
            }
            index.seeded[manifest.id] = manifest.version
            this.audit({
              action: 'update',
              pluginId: manifest.id,
              origin: 'builtin',
              version: manifest.version,
              detail: `builtin ${existing.version} -> ${manifest.version}`
            })
            changed = true
          } catch {
            /* 单个插件更新失败不阻塞启动 */
          }
        }
        continue
      }
      if (index.seeded[manifest.id] !== undefined) continue // 用户卸载过，不复活
      try {
        replaceDirAtomically(src, userRoot, manifest.id)
        index.records[manifest.id] = {
          origin: 'builtin',
          installedAt: Date.now(),
          updatedAt: Date.now(),
          version: manifest.version,
          sourcePath: src
        }
        index.seeded[manifest.id] = manifest.version
        this.audit({
          action: 'install',
          pluginId: manifest.id,
          origin: 'builtin',
          version: manifest.version
        })
        changed = true
      } catch {
        /* ignore */
      }
    }
    if (changed) this.writeIndex(index)
  }

  scan(force = false): FrondPluginListResult {
    if (!this.cache || force) {
      this.syncBuiltinPlugins()
      const result = this.scanNow()
      this.cache = result
    }
    return this.decorate(this.cache)
  }

  private scanNow(): FrondPluginListResult {
    const rootDir = this.resolveRoot()
    const index = this.readIndex()
    const devDirs = this.devDirs()
    const plugins: InstalledFrondPlugin[] = []
    const invalid: Array<{ dir: string; reason: string }> = []
    let dirs: string[] = []
    try {
      dirs = existsSync(rootDir)
        ? readdirSync(rootDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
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
          continue
        }
        if (devDirs[parsed.id]) continue // 开发版覆盖已安装版
        if (!existsSync(join(base, parsed.main))) {
          invalid.push({ dir, reason: `入口文件不存在：${parsed.main}` })
          continue
        }
        const record = index.records[parsed.id]
        plugins.push({
          ...parsed,
          enabled: true,
          rootDir: base,
          ...(record
            ? {
                installMeta: {
                  origin: record.origin,
                  installedAt: record.installedAt,
                  updatedAt: record.updatedAt,
                  ...(record.sourcePath ? { sourcePath: record.sourcePath } : {})
                }
              }
            : {})
        })
      } catch (e) {
        invalid.push({ dir, reason: `清单解析失败：${(e as Error).message}` })
      }
    }
    // 开发插件（原地加载）
    for (const [id, dir] of Object.entries(devDirs)) {
      try {
        if (!existsSync(dir) || !statSync(dir).isDirectory()) {
          invalid.push({ dir: id, reason: `开发目录不存在：${dir}` })
          continue
        }
        const raw = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) as unknown
        const parsed = validateManifest(raw, id)
        if (typeof parsed === 'string') {
          invalid.push({ dir: id, reason: parsed })
          continue
        }
        if (!parsed.devServer && !existsSync(join(dir, parsed.main))) {
          invalid.push({ dir: id, reason: `入口文件不存在：${parsed.main}` })
          continue
        }
        plugins.push({
          ...parsed,
          enabled: true,
          devServer: parsed.devServer,
          rootDir: dir,
          installMeta: {
            origin: 'dev',
            installedAt: Date.now(),
            updatedAt: Date.now(),
            sourcePath: dir
          }
        })
      } catch (e) {
        invalid.push({ dir: id, reason: `清单解析失败：${(e as Error).message}` })
      }
    }
    plugins.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    return { plugins, invalid, rootDir }
  }

  private decorate(result: FrondPluginListResult): FrondPluginListResult {
    const disabled = this.disabledIds()
    return {
      rootDir: result.rootDir,
      invalid: result.invalid,
      plugins: result.plugins.map((p) => ({
        ...p,
        enabled: !disabled.has(p.id) && !p.invalidReason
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
    this.audit({ action: enabled ? 'enable' : 'disable', pluginId: id, version: plugin.version })
    return true
  }

  /** 解析 plugin://<id>/<relative> 到磁盘路径；不在清单/越界/符号链接逃逸一律返回 null */
  resolveAsset(id: string, relative: string): string | null {
    const plugin = this.get(id)
    if (!plugin) return null
    const clean = relative.replace(/^\/+/, '').split(/[?#]/)[0] ?? ''
    if (!clean || clean.includes('..') || clean.includes('\\') || clean.includes('\0')) return null
    const root = resolve(plugin.rootDir)
    const target = resolve(root, clean)
    if (target !== root && !target.startsWith(root + sep)) return null
    if (!existsSync(target)) return null
    try {
      const realRoot = realpathSync(root)
      const realTarget = realpathSync(target)
      if (realTarget !== realRoot && !realTarget.startsWith(realRoot + sep)) return null
      return realTarget
    } catch {
      return null
    }
  }

  /**
   * 从本地目录导入/更新启动器插件（原子替换）。
   * 允许源目录名与插件 id 不一致（以 plugin.json 的 id 为准）。
   */
  importFromDir(srcDir: string, origin: FrondPluginOrigin = 'local'): FrondPluginInstallResult {
    try {
      if (!existsSync(srcDir) || !statSync(srcDir).isDirectory()) {
        return { ok: false, error: '导入目录不存在' }
      }
      const raw = JSON.parse(readFileSync(join(srcDir, 'plugin.json'), 'utf8')) as Record<
        string,
        unknown
      >
      const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
      if (!PLUGIN_ID_RE.test(id)) return { ok: false, error: '无效插件 id' }
      const parsed = validateManifest(raw, id)
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      if (!parsed.devServer && !existsSync(join(srcDir, parsed.main))) {
        return { ok: false, error: `入口文件不存在：${parsed.main}` }
      }
      const userRoot = this.resolveRoot()
      if (!existsSync(userRoot)) mkdirSync(userRoot, { recursive: true })
      const existed = existsSync(join(userRoot, id))
      const index = this.readIndex()
      const prev = index.records[id]
      replaceDirAtomically(srcDir, userRoot, id)
      const now = Date.now()
      index.records[id] = {
        origin: origin === 'builtin' ? 'builtin' : origin === 'market' ? 'market' : 'local',
        installedAt: prev?.installedAt ?? now,
        updatedAt: now,
        version: parsed.version,
        sourcePath: resolve(srcDir)
      }
      if (origin === 'builtin') index.seeded[id] = parsed.version
      this.writeIndex(index)
      this.invalidate()
      this.audit({
        action: existed ? 'update' : 'install',
        pluginId: id,
        origin: index.records[id]!.origin,
        version: parsed.version,
        detail: resolve(srcDir)
      })
      return { ok: true, plugin: this.get(id) ?? undefined }
    } catch (e) {
      return { ok: false, error: `导入失败：${(e as Error).message}` }
    }
  }

  removePlugin(id: string): { ok: boolean; error?: string } {
    if (!PLUGIN_ID_RE.test(id)) return { ok: false, error: '无效插件 id' }
    const dev = this.devDirs()
    if (dev[id]) {
      delete dev[id]
      this.saveDevDirs(dev)
      this.invalidate()
      this.audit({ action: 'dev-unregister', pluginId: id, origin: 'dev' })
      return { ok: true }
    }
    const userRoot = this.resolveRoot()
    const target = resolve(userRoot, id)
    if (!target.startsWith(resolve(userRoot) + sep)) return { ok: false, error: '无效路径' }
    if (!existsSync(target)) return { ok: false, error: '插件未安装' }
    try {
      const plugin = this.get(id)
      rmSync(target, { recursive: true, force: true })
      const index = this.readIndex()
      delete index.records[id]
      this.writeIndex(index)
      for (const row of this.prefs.getAll()) {
        if (row.key.startsWith(`frond.plugin.kv.${id}.`)) this.prefs.delete(row.key)
      }
      this.prefs.delete(prefKey(id))
      this.prefs.delete(SEARCH_KEY_PREFIX + id)
      this.invalidate()
      this.audit({
        action: 'uninstall',
        pluginId: id,
        version: plugin?.version,
        origin: plugin?.installMeta?.origin
      })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: `卸载失败：${(e as Error).message}` }
    }
  }

  // ─── 开发插件 ───

  registerDevPlugin(dir: string): { ok: boolean; pluginId?: string; error?: string } {
    if (!existsSync(dir) || !statSync(dir).isDirectory())
      return { ok: false, error: '开发目录不存在' }
    try {
      const raw = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) as Record<
        string,
        unknown
      >
      const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
      if (!PLUGIN_ID_RE.test(id)) return { ok: false, error: '无效插件 id' }
      const parsed = validateManifest(raw, id)
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      if (!parsed.devServer && !existsSync(join(dir, parsed.main))) {
        return { ok: false, error: `入口文件不存在：${parsed.main}` }
      }
      const dev = this.devDirs()
      dev[id] = resolve(dir)
      this.saveDevDirs(dev)
      this.invalidate()
      this.audit({
        action: 'dev-register',
        pluginId: id,
        origin: 'dev',
        version: parsed.version,
        detail: resolve(dir)
      })
      return { ok: true, pluginId: id }
    } catch (e) {
      return { ok: false, error: `读取清单失败：${(e as Error).message}` }
    }
  }

  unregisterDevPlugin(id: string): { ok: boolean; error?: string } {
    const dev = this.devDirs()
    if (!dev[id]) return { ok: false, error: '未登记该开发插件' }
    delete dev[id]
    this.saveDevDirs(dev)
    this.invalidate()
    this.audit({ action: 'dev-unregister', pluginId: id, origin: 'dev' })
    return { ok: true }
  }

  /** 开发插件目录（含源目录），用于界面展示与文件监听 */
  listDevDirs(): Array<{ id: string; dir: string }> {
    return Object.entries(this.devDirs()).map(([id, dir]) => ({ id, dir }))
  }

  // ─── 偏好（按清单声明校验）───

  getPreferences(id: string): Record<string, string | boolean> {
    const plugin = this.get(id)
    const stored = this.prefs.getJson<Record<string, unknown>>(prefKey(id), {})
    const out: Record<string, string | boolean> = {}
    if (!plugin) return out
    for (const decl of plugin.preferences ?? []) {
      const raw = stored?.[decl.name]
      if (raw !== undefined) {
        const allowed = safePrefValueAllowed(decl, raw)
        if (allowed !== null) {
          out[decl.name] = allowed
          continue
        }
      }
      if (decl.default !== undefined) out[decl.name] = decl.default
    }
    return out
  }

  getPreference(
    id: string,
    name: string
  ): { ok: boolean; value?: string | boolean; error?: string } {
    const plugin = this.get(id)
    if (!plugin) return { ok: false, error: '插件不存在' }
    const decl = (plugin.preferences ?? []).find((p) => p.name === name)
    if (!decl) return { ok: false, error: `未声明的偏好项：${name}` }
    const values = this.getPreferences(id)
    return { ok: true, value: values[name] }
  }

  setPreference(id: string, name: string, value: unknown): { ok: boolean; error?: string } {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) return { ok: false, error: '无效偏好名' }
    const plugin = this.get(id)
    if (!plugin) return { ok: false, error: '插件不存在' }
    const decl = (plugin.preferences ?? []).find((p) => p.name === name)
    if (!decl) return { ok: false, error: `未声明的偏好项：${name}` }
    const allowed = safePrefValueAllowed(decl, value)
    if (allowed === null) return { ok: false, error: '偏好值不符合声明类型' }
    const stored = this.prefs.getJson<Record<string, unknown>>(prefKey(id), {})
    stored[name] = allowed
    this.prefs.setJson(prefKey(id), stored)
    return { ok: true }
  }

  // ─── 插件 KV ───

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

  // ─── 搜索条目（searchable 门控）───

  setSearchItems(id: string, rawItems: unknown): boolean {
    if (!this.legacyMode) {
      const plugin = this.get(id)
      if (!plugin || plugin.searchable !== true) return false
    }
    const items = sanitizePluginSearchItems(rawItems)
    this.prefs.setJson(SEARCH_KEY_PREFIX + id, items)
    return true
  }

  getSearchItems(id: string): PluginSearchItem[] {
    const raw = this.prefs.getJson<unknown>(SEARCH_KEY_PREFIX + id, [])
    return sanitizePluginSearchItems(raw)
  }

  listSearchItems(): PluginSearchItemStored[] {
    const out: PluginSearchItemStored[] = []
    for (const plugin of this.list().plugins) {
      if (!plugin.enabled || plugin.searchable !== true) continue
      for (const item of this.getSearchItems(plugin.id)) {
        out.push({ ...item, pluginId: plugin.id, pluginName: plugin.name })
      }
      if (out.length >= 300) break
    }
    return out.slice(0, 300)
  }

  clearSearchItems(id: string): void {
    this.prefs.delete(SEARCH_KEY_PREFIX + id)
  }

  /** 已启用且声明 ai.run 权限的插件上下文动作 */
  listContextActions(): PluginContextActionDef[] {
    const out: PluginContextActionDef[] = []
    for (const plugin of this.list().plugins) {
      if (!plugin.enabled || !plugin.permissions.includes('ai.run')) continue
      for (const action of plugin.contextActions ?? []) {
        out.push({
          ...action,
          pluginId: plugin.id,
          pluginName: plugin.name,
          output: action.output === 'chat' ? 'chat' : 'preview'
        })
      }
    }
    return out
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

function readInstalledManifest(dir: string, id: string): FrondPluginManifest | null {
  try {
    const raw = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) as unknown
    const parsed = validateManifest(raw, id)
    return typeof parsed === 'string' ? null : parsed
  } catch {
    return null
  }
}

/** 复制到同根临时目录 → 校验 → 删除旧目录 → rename 落位；失败清理临时目录 */
function replaceDirAtomically(srcDir: string, rootDir: string, id: string): void {
  const staging = join(
    rootDir,
    `.staging-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  )
  const target = join(rootDir, id)
  try {
    cpSync(srcDir, staging, {
      recursive: true,
      filter: (src) => !src.includes(`${sep}.git${sep}`) && !src.endsWith(`${sep}.DS_Store`)
    })
    const stagedManifest = readInstalledManifest(staging, id)
    if (!stagedManifest) throw new Error('暂存清单校验失败')
    if (!stagedManifest.devServer && !existsSync(join(staging, stagedManifest.main))) {
      throw new Error(`入口文件不存在：${stagedManifest.main}`)
    }
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    renameSync(staging, target)
  } catch (e) {
    try {
      if (existsSync(staging)) rmSync(staging, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    throw e
  }
}

export function validateManifest(raw: unknown, dirName: string): FrondPluginManifest | string {
  if (!raw || typeof raw !== 'object') return 'plugin.json 不是对象'
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id.trim() : ''
  if (!PLUGIN_ID_RE.test(id)) return '无效插件 id'
  if (id !== dirName) return `插件 id 与目录名不一致：${id} ≠ ${dirName}`
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name) return '缺少 name'
  const version =
    typeof o.version === 'string' && o.version.trim() ? o.version.trim().slice(0, 40) : '0.0.0'
  const description = typeof o.description === 'string' ? o.description.slice(0, 500) : ''
  const main = typeof o.main === 'string' ? o.main.trim() : ''
  if (!MAIN_RE.test(main)) return 'main 必须是指向插件目录内 .html 的相对文件名'
  let devServer: string | undefined
  if (o.devServer !== undefined) {
    if (!isSafeDevServer(o.devServer))
      return 'devServer 仅支持 http://127.0.0.1 或 http://localhost'
    devServer = o.devServer.replace(/\/+$/, '')
  }
  const commands: FrondPluginCommand[] = []
  if (Array.isArray(o.commands)) {
    for (const c of o.commands as Array<Record<string, unknown>>) {
      if (typeof c?.code !== 'string' || !c.code.trim()) continue
      const mode: PluginCommandMode = sanitizePluginCommandMode(c.mode) ?? 'view'
      const args = sanitizePluginArguments(c.arguments)
      commands.push({
        code: c.code.trim().slice(0, 80),
        title:
          typeof c.title === 'string' && c.title.trim()
            ? c.title.trim().slice(0, 120)
            : c.code.trim(),
        description: typeof c.description === 'string' ? c.description.slice(0, 300) : undefined,
        mode,
        ...(args.length > 0 ? { arguments: args } : {})
      })
      if (commands.length >= 30) break
    }
  }
  const permissions: FrondPluginPermission[] = []
  if (Array.isArray(o.permissions)) {
    for (const p of o.permissions) {
      if (isPluginPermission(p) && !permissions.includes(p)) permissions.push(p)
    }
  }
  const preferences = sanitizePluginPreferences(o.preferences)
  const contextActions = sanitizePluginContextActions(o.contextActions)
  const icon = typeof o.icon === 'string' ? o.icon.trim().slice(0, 80) : undefined
  const api = o.api === 'react' ? 'react' : undefined
  const searchable = o.searchable === true ? true : undefined
  return {
    id,
    name: name.slice(0, 120),
    version,
    description,
    author: typeof o.author === 'string' ? o.author.slice(0, 80) : undefined,
    main,
    ...(icon ? { icon } : {}),
    ...(api ? { api } : {}),
    ...(searchable ? { searchable } : {}),
    ...(devServer ? { devServer } : {}),
    commands,
    permissions,
    preferences,
    contextActions
  }
}

export const pluginRegistryService = new PluginRegistryService()
