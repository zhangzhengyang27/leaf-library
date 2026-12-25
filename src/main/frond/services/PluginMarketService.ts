/**
 * Leaf × Frond · 启动器插件市场与更新
 *
 * - 内置市场：随包 `resources/frond-plugins` 的 22 个内置插件（无需联网）
 * - 远程市场：可选配置 https 索引地址（偏好 `frond.plugins.remoteIndexUrl`），
 *   下载走 SSRF 校验 + 体积上限 + SHA-256 校验 + 安全解包
 * - 自动更新：启动 30s 首查 + 每 24h；静默更新若新增权限则阻断并通知用户手动确认
 * - 来源区分 bundled / remote；仅远程来源参与静默自动更新（内置由注册表启动同步负责）
 */
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { app } from 'electron'
import { frondPreferencesService } from './FrondPreferencesService'
import { pluginRegistryService } from './PluginRegistryService'
import { extractPluginPackage } from '../utils/zipExtract'
import {
  assertPublicPluginUrl,
  readBodyWithLimit,
  PLUGIN_DOWNLOAD_MAX_BYTES,
  PLUGIN_REGISTRY_MAX_BYTES
} from '../../services/pluginDownloadPolicy'
import { NotificationService, NotificationType } from '../../services/NotificationService'
import { log } from './LogService'
import { isPluginPermission, compareSemver, parseSemver } from '@shared/frond/pluginProtocol'
import type {
  FrondPluginInstallResult,
  FrondPluginMarketItem,
  FrondPluginMarketListResult,
  FrondPluginPermission
} from '@shared/frond/wire/plugins'

const REMOTE_URL_KEY = 'frond.plugins.remoteIndexUrl'
const AUTO_UPDATE_KEY = 'frond.plugins.autoUpdate'
const CACHE_FILE = 'frond-market-cache.json'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const REMOTE_TIMEOUT_MS = 10_000
const MAX_REMOTE_ITEMS = 200
const FIRST_CHECK_DELAY_MS = 30_000
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,64}$/i

interface PrefLike {
  getJson<T>(key: string, fallback: T): T
  setJson(key: string, value: unknown): void
}

interface RemoteEntry {
  id: string
  name: string
  version: string
  description: string
  author?: string
  icon?: string
  permissions: FrondPluginPermission[]
  download: string
  sha256?: string
}

interface RemoteCache {
  fetchedAt: number
  url: string
  entries: RemoteEntry[]
}

export interface PluginUpdateOutcome {
  updated: Array<{ id: string; name: string }>
  blocked: Array<{ id: string; name: string; addedPermissions: string[] }>
  failed: Array<{ id: string; error: string }>
  checkedAt: number
}

function sanitizeRemoteEntry(raw: unknown): RemoteEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id.trim() : ''
  if (!PLUGIN_ID_RE.test(id)) return null
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 120) : ''
  const version = typeof o.version === 'string' ? o.version.trim().slice(0, 40) : ''
  if (!name || !parseSemver(version)) return null
  const download = typeof o.download === 'string' ? o.download.trim() : ''
  if (!/^https:\/\//i.test(download)) return null
  const permissions: FrondPluginPermission[] = []
  if (Array.isArray(o.permissions)) {
    for (const p of o.permissions) {
      if (isPluginPermission(p) && !permissions.includes(p)) permissions.push(p)
    }
  }
  const entry: RemoteEntry = {
    id,
    name,
    version,
    description: typeof o.description === 'string' ? o.description.slice(0, 500) : '',
    permissions,
    download
  }
  if (typeof o.author === 'string') entry.author = o.author.slice(0, 80)
  if (typeof o.icon === 'string') entry.icon = o.icon.slice(0, 80)
  if (typeof o.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(o.sha256)) {
    entry.sha256 = o.sha256.toLowerCase()
  }
  return entry
}

export class PluginMarketService {
  private readonly prefs: PrefLike
  private timer: ReturnType<typeof setInterval> | null = null
  private firstCheck: ReturnType<typeof setTimeout> | null = null
  private checking = false
  private readonly onUpdated?: () => void

  constructor(prefs?: PrefLike, onUpdated?: () => void) {
    this.prefs = prefs ?? frondPreferencesService
    this.onUpdated = onUpdated
  }

  private cachePath(): string {
    return join(app.getPath('userData'), CACHE_FILE)
  }

  private readCache(): RemoteCache | null {
    try {
      const raw = JSON.parse(readFileSync(this.cachePath(), 'utf8')) as Partial<RemoteCache>
      if (!raw || typeof raw.url !== 'string' || !Array.isArray(raw.entries)) return null
      return {
        fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : 0,
        url: raw.url,
        entries: raw.entries.map(sanitizeRemoteEntry).filter((e): e is RemoteEntry => e !== null)
      }
    } catch {
      return null
    }
  }

  private writeCache(cache: RemoteCache): void {
    try {
      const dir = app.getPath('userData')
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(this.cachePath(), JSON.stringify(cache), 'utf8')
    } catch {
      /* 缓存写失败不影响内存结果 */
    }
  }

  getRemoteIndexUrl(): string {
    const raw = this.prefs.getJson<unknown>(REMOTE_URL_KEY, '')
    return typeof raw === 'string' ? raw : ''
  }

  isAutoUpdateEnabled(): boolean {
    return this.prefs.getJson<unknown>(AUTO_UPDATE_KEY, true) !== false
  }

  setRemoteIndexUrl(raw: unknown): { ok: boolean; error?: string } {
    const url = typeof raw === 'string' ? raw.trim() : ''
    if (!url) {
      this.prefs.setJson(REMOTE_URL_KEY, '')
      return { ok: true }
    }
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:') return { ok: false, error: '远程索引只允许 https 地址' }
    } catch {
      return { ok: false, error: '远程索引地址不是合法 URL' }
    }
    this.prefs.setJson(REMOTE_URL_KEY, url)
    return { ok: true }
  }

  private bundledEntries(): RemoteEntry[] {
    const root = pluginRegistryService.resolveBundledRoot()
    if (!existsSync(root)) return []
    let dirs: string[] = []
    try {
      dirs = readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => d.name)
    } catch {
      return []
    }
    const out: RemoteEntry[] = []
    for (const dir of dirs) {
      try {
        const raw = JSON.parse(readFileSync(join(root, dir, 'plugin.json'), 'utf8')) as Record<
          string,
          unknown
        >
        const id = typeof raw.id === 'string' ? raw.id : ''
        const name = typeof raw.name === 'string' ? raw.name : id
        const version = typeof raw.version === 'string' ? raw.version : '0.0.0'
        if (!PLUGIN_ID_RE.test(id) || id !== dir) continue
        const permissions: FrondPluginPermission[] = []
        if (Array.isArray(raw.permissions)) {
          for (const p of raw.permissions) {
            if (isPluginPermission(p) && !permissions.includes(p)) permissions.push(p)
          }
        }
        out.push({
          id,
          name,
          version,
          description: typeof raw.description === 'string' ? raw.description : '',
          author: typeof raw.author === 'string' ? raw.author : undefined,
          icon: typeof raw.icon === 'string' ? raw.icon : undefined,
          permissions,
          download: join(root, dir)
        })
      } catch {
        /* 损坏的内置插件由注册表报告 invalid */
      }
    }
    return out
  }

  /** 拉取远程索引并写缓存；未配置地址时直接报错 */
  async refreshRemoteIndex(): Promise<{ ok: boolean; error?: string; count?: number }> {
    const url = this.getRemoteIndexUrl()
    if (!url) return { ok: false, error: '未配置远程插件索引地址' }
    const checked = await assertPublicPluginUrl(url)
    if (!checked.ok) return { ok: false, error: checked.error }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS)
    try {
      const resp = await fetch(checked.url.href, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { Accept: 'application/json' }
      })
      if (!resp.ok) return { ok: false, error: `索引请求失败：HTTP ${resp.status}` }
      const body = await readBodyWithLimit(resp.body, PLUGIN_REGISTRY_MAX_BYTES)
      if (!body.ok) return { ok: false, error: body.error }
      const parsed = JSON.parse(body.buf.toString('utf8')) as { plugins?: unknown }
      const rawList = Array.isArray(parsed?.plugins) ? parsed.plugins : []
      const entries: RemoteEntry[] = []
      const seen = new Set<string>()
      for (const item of rawList) {
        const entry = sanitizeRemoteEntry(item)
        if (!entry || seen.has(entry.id)) continue
        seen.add(entry.id)
        entries.push(entry)
        if (entries.length >= MAX_REMOTE_ITEMS) break
      }
      this.writeCache({ fetchedAt: Date.now(), url, entries })
      return { ok: true, count: entries.length }
    } catch (e) {
      const msg =
        (e as Error).name === 'AbortError'
          ? '索引请求超时'
          : `索引请求失败：${(e as Error).message}`
      return { ok: false, error: msg }
    } finally {
      clearTimeout(timer)
    }
  }

  private mapItems(
    entries: Array<{ entry: RemoteEntry; source: 'bundled' | 'remote' }>
  ): FrondPluginMarketItem[] {
    const list = pluginRegistryService.list()
    const installed = new Map(list.plugins.map((p) => [p.id, p]))
    return entries.map(({ entry, source }) => {
      const cur = installed.get(entry.id)
      return {
        id: entry.id,
        name: entry.name,
        version: entry.version,
        description: entry.description,
        author: entry.author,
        icon: entry.icon,
        permissions: entry.permissions,
        installedVersion: cur?.version,
        updatable: cur ? compareSemver(entry.version, cur.version) > 0 : false,
        source,
        download: source === 'bundled' ? entry.download : entry.download
      }
    })
  }

  async listMarket(opts: { refreshIfStale?: boolean } = {}): Promise<FrondPluginMarketListResult> {
    const bundled = this.bundledEntries().map((entry) => ({ entry, source: 'bundled' as const }))
    const url = this.getRemoteIndexUrl()
    let remoteError: string | undefined
    let remoteEntries: RemoteEntry[] = []
    if (url) {
      let cache = this.readCache()
      const stale = !cache || cache.url !== url || Date.now() - cache.fetchedAt > CACHE_TTL_MS
      if ((opts.refreshIfStale ?? true) && stale) {
        const refreshed = await this.refreshRemoteIndex()
        if (!refreshed.ok) remoteError = refreshed.error
        cache = this.readCache()
      }
      if (cache && cache.url === url) remoteEntries = cache.entries
    }
    const byId = new Map<string, { entry: RemoteEntry; source: 'bundled' | 'remote' }>()
    for (const item of bundled) byId.set(item.entry.id, item)
    for (const entry of remoteEntries) byId.set(entry.id, { entry, source: 'remote' })
    return {
      items: this.mapItems(Array.from(byId.values())),
      remoteConfigured: Boolean(url),
      ...(remoteError ? { remoteError } : {})
    }
  }

  private async fetchRemotePackage(
    entry: RemoteEntry
  ): Promise<{ ok: true; zipPath: string } | { ok: false; error: string }> {
    const checked = await assertPublicPluginUrl(entry.download)
    if (!checked.ok) return { ok: false, error: checked.error }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30_000)
    try {
      const resp = await fetch(checked.url.href, { signal: controller.signal, redirect: 'follow' })
      if (!resp.ok) return { ok: false, error: `下载失败：HTTP ${resp.status}` }
      const body = await readBodyWithLimit(resp.body, PLUGIN_DOWNLOAD_MAX_BYTES)
      if (!body.ok) return { ok: false, error: body.error }
      if (entry.sha256) {
        const actual = createHash('sha256').update(body.buf).digest('hex')
        if (actual !== entry.sha256) return { ok: false, error: '安装包 SHA-256 校验失败' }
      }
      const dir = join(tmpdir(), 'leaf-plugin-downloads')
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const zipPath = join(dir, `${entry.id}-${Date.now()}.zip`)
      writeFileSync(zipPath, body.buf)
      return { ok: true, zipPath }
    } catch (e) {
      return {
        ok: false,
        error: (e as Error).name === 'AbortError' ? '下载超时' : `下载失败：${(e as Error).message}`
      }
    } finally {
      clearTimeout(timer)
    }
  }

  /** 安装/更新市场条目；silent 时若新增权限则阻断（返回 blocked 由调用方通知） */
  async installFromMarket(
    id: string,
    opts: { silent?: boolean } = {}
  ): Promise<FrondPluginInstallResult & { blocked?: boolean; addedPermissions?: string[] }> {
    const market = await this.listMarket({ refreshIfStale: false })
    const item = market.items.find((x) => x.id === id)
    if (!item) return { ok: false, error: '市场中不存在该插件' }
    const cur = pluginRegistryService.get(id)
    if (cur) {
      if (compareSemver(item.version, cur.version) <= 0) {
        return { ok: false, error: `已是最新版本（${cur.version}）` }
      }
      const added = item.permissions.filter((p) => !cur.permissions.includes(p as never))
      if (opts.silent && added.length > 0) {
        return {
          ok: false,
          blocked: true,
          addedPermissions: added,
          error: `新版本新增权限：${added.join(', ')}`
        }
      }
    }
    if (item.source === 'bundled') {
      const src = item.download
      if (!src || !existsSync(src)) return { ok: false, error: '内置插件源不存在' }
      const res = pluginRegistryService.importFromDir(src, 'builtin')
      if (res.ok) this.onUpdated?.()
      return res
    }
    const fetched = await this.fetchRemotePackage({
      id: item.id,
      name: item.name,
      version: item.version,
      description: item.description,
      permissions: item.permissions,
      download: item.download ?? '',
      sha256: this.cachedSha256(id, item.version)
    })
    if (!fetched.ok) return { ok: false, error: fetched.error }
    const tempDir = join(tmpdir(), `leaf-plugin-pkg-${id}-${Date.now()}`)
    try {
      const extracted = await extractPluginPackage(fetched.zipPath, tempDir)
      if (!extracted.ok || !extracted.dir)
        return { ok: false, error: extracted.error ?? '解包失败' }
      const res = pluginRegistryService.importFromDir(extracted.dir, 'market')
      if (res.ok) this.onUpdated?.()
      return res
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
      rmSync(fetched.zipPath, { force: true })
    }
  }

  private cachedSha256(id: string, version: string): string | undefined {
    const cache = this.readCache()
    const hit = cache?.entries.find((e) => e.id === id && e.version === version)
    return hit?.sha256
  }

  async checkForUpdates(): Promise<{ items: FrondPluginMarketItem[]; error?: string }> {
    const market = await this.listMarket({ refreshIfStale: true })
    const items = market.items.filter((x) => x.updatable)
    return { items, ...(market.remoteError ? { error: market.remoteError } : {}) }
  }

  /** 跑一轮自动更新（内置由启动同步负责，这里只处理远程来源） */
  async runUpdateCheck(): Promise<PluginUpdateOutcome> {
    const outcome: PluginUpdateOutcome = {
      updated: [],
      blocked: [],
      failed: [],
      checkedAt: Date.now()
    }
    if (!this.getRemoteIndexUrl()) return outcome
    const refreshed = await this.refreshRemoteIndex()
    if (!refreshed.ok) return outcome
    const market = await this.listMarket({ refreshIfStale: false })
    for (const item of market.items.filter((x) => x.updatable && x.source === 'remote')) {
      try {
        const res = await this.installFromMarket(item.id, { silent: true })
        if (res.ok) outcome.updated.push({ id: item.id, name: item.name })
        else if (res.blocked) {
          outcome.blocked.push({
            id: item.id,
            name: item.name,
            addedPermissions: res.addedPermissions ?? []
          })
        } else {
          outcome.failed.push({ id: item.id, error: res.error ?? '未知错误' })
        }
      } catch (e) {
        outcome.failed.push({ id: item.id, error: (e as Error).message })
      }
    }
    for (const b of outcome.blocked) {
      NotificationService.getInstance().show(
        NotificationType.INFO,
        `插件 ${b.name} 有新版本`,
        `新增权限：${b.addedPermissions.join('、') || '未知'}，请在插件中心手动确认更新`
      )
      log.warn('pluginAutoUpdate', `blocked ${b.id}: +${b.addedPermissions.join(',')}`)
    }
    if (outcome.updated.length > 0) this.onUpdated?.()
    return outcome
  }

  startAutoUpdate(): void {
    if (this.firstCheck) clearTimeout(this.firstCheck)
    if (this.timer) clearInterval(this.timer)
    const auto = this.prefs.getJson<unknown>(AUTO_UPDATE_KEY, true)
    if (auto === false) return
    this.firstCheck = setTimeout(() => {
      void this.tickAutoUpdate()
    }, FIRST_CHECK_DELAY_MS)
    this.firstCheck.unref?.()
    this.timer = setInterval(() => {
      void this.tickAutoUpdate()
    }, CHECK_INTERVAL_MS)
    this.timer.unref?.()
  }

  private async tickAutoUpdate(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      await this.runUpdateCheck()
    } catch (e) {
      log.error('pluginAutoUpdate', `failed: ${(e as Error).message}`, e)
    } finally {
      this.checking = false
    }
  }

  stopAutoUpdate(): void {
    if (this.firstCheck) clearTimeout(this.firstCheck)
    if (this.timer) clearInterval(this.timer)
    this.firstCheck = null
    this.timer = null
  }

  setAutoUpdateEnabled(enabled: boolean): void {
    this.prefs.setJson(AUTO_UPDATE_KEY, enabled === true)
    this.stopAutoUpdate()
    if (enabled) this.startAutoUpdate()
  }
}

export const pluginMarketService = new PluginMarketService()
