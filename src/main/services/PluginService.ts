/**
 * Leaf · PluginService（阶段 5.1 插件系统 MVP，D-014）
 *
 * - 插件 = 本地目录：userData/plugins/<id>/ 或自定义目录（pref key `plugins:extraDir`）
 * - 每个插件目录含 manifest.json：{ id, name, version, category, entry, permissions, formats }
 * - category：inspector（检查器区块）/ format（格式预览渲染器）/ window / development
 * - 沙箱：渲染层 sandbox iframe + postMessage 白名单桥（不开 nodeIntegration），本服务只负责
 *   扫描、manifest 解析与文件读取；运行环境全在渲染层 iframe。
 */
import {
  appendFileSync,
  cpSync,
  readdirSync,
  readFileSync,
  existsSync,
  lstatSync,
  renameSync,
  rmSync,
  statSync,
  realpathSync,
  writeFileSync
} from 'fs'
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { dirname, join, resolve, sep } from 'path'
import { createWriteStream, mkdirSync } from 'fs'
import { app } from 'electron'
import yauzl from 'yauzl'
import type { ManagedPlugin, PluginCategory, PluginManifest, InstalledPlugin } from '@shared/plugin'
import { isPluginPermission } from '@shared/plugin'
import { prefRepository } from '../db/repos/PrefRepository'
import type { PrefRepository } from '../db/repos/PrefRepository'
import {
  PLUGIN_DOWNLOAD_MAX_BYTES,
  PLUGIN_DOWNLOAD_MAX_REDIRECTS,
  PLUGIN_REGISTRY_MAX_BYTES,
  assertPublicPluginUrl,
  readBodyWithLimit,
  validatePluginDownloadUrl
} from './pluginDownloadPolicy'

const PLUGIN_ROOT = 'plugins'
const EXTRA_DIR_PREF = 'plugins:extraDir'
const ENABLED_PREF_PREFIX = 'plugins:enabled:'
const PUBLISHER_PREF_PREFIX = 'plugins:publisher:'
const SIGNATURE_SUFFIX = '.sig'
/** 审查 2026-12-17：解包上限（条目数 + 解压后总字节），防 zip bomb 撑爆磁盘 */
const PLUGIN_ZIP_MAX_ENTRIES = 5000
const PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024

/**
 * I-09：签名是插件包旁的分离文件 `<x>.leafplugin.sig`（JSON）：
 * `{ publisher, publicKey, signature, sha256? }`
 * - signature = Ed25519(sha256(zip 字节) 的十六进制字符串)
 * - publicKey = PEM；首次安装记录 publisher→fingerprint（TOFU），后续换钥即拒绝
 * - 未签名包仍可装，但必须由调用方显式传 allowUntrusted（UI 二次确认）
 */
interface PluginSignatureInfo {
  status: 'verified' | 'unsigned' | 'invalid'
  publisher?: string
  fingerprint?: string
  /** 该 publisher 的指纹是否与首次安装时一致 */
  publisherKnown?: boolean
  error?: string
}

/** M-06：静态 registry 的一条目；url/sha256 必须由发布方给出，宿主只按此下载校验 */
export interface PluginRegistryEntry {
  id: string
  name: string
  version: string
  url: string
  sha256?: string
  description?: string
  category?: PluginCategory
  permissions?: string[]
}

function fingerprintOf(publicKeyPem: string): string {
  return createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 32)
}

function readSignatureInfo(zipPath: string, sha256: string): PluginSignatureInfo {
  const sigPath = `${zipPath}${SIGNATURE_SUFFIX}`
  if (!existsSync(sigPath)) return { status: 'unsigned' }
  try {
    const raw = JSON.parse(readFileSync(sigPath, 'utf-8')) as {
      publisher?: unknown
      publicKey?: unknown
      signature?: unknown
      sha256?: unknown
    }
    const publisher = typeof raw.publisher === 'string' ? raw.publisher.trim() : ''
    const publicKeyPem = typeof raw.publicKey === 'string' ? raw.publicKey : ''
    const signature = typeof raw.signature === 'string' ? raw.signature : ''
    if (typeof raw.sha256 === 'string' && raw.sha256 !== sha256) {
      return { status: 'invalid', error: '签名内哈希与包哈希不一致（包已被改动）' }
    }
    if (!publisher || !publicKeyPem || !signature) {
      return { status: 'invalid', error: 'plugin.sig 缺少 publisher/publicKey/signature' }
    }
    const key = createPublicKey(publicKeyPem)
    const ok = verifySignature(
      null,
      Buffer.from(sha256, 'utf-8'),
      key,
      Buffer.from(signature, 'base64')
    )
    if (!ok) return { status: 'invalid', error: '签名校验失败（包内容或签名被篡改）' }
    return { status: 'verified', publisher, fingerprint: fingerprintOf(publicKeyPem) }
  } catch (err) {
    return { status: 'invalid', error: `签名文件无法解析：${(err as Error).message}` }
  }
}

function parseManifest(dir: string): PluginManifest | null {
  try {
    const raw = readFileSync(join(dir, 'manifest.json'), 'utf-8')
    const m = JSON.parse(raw) as Partial<PluginManifest>
    if (!m.id || !m.name || !m.version || !m.category || !m.entry) return null
    // D-025 终审 C1：id 参与目录名拼接（join(root, id)），不做字符集校验等于给
    // 恶意包一条「../../ 任意写盘」的路。目录名只允许安全字符。
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(m.id))) return null
    // category 枚举校验（审查 P3-11）：非法值会让渲染层 PluginCategory switch 静默落空
    const VALID_CATEGORIES: PluginCategory[] = ['inspector', 'format', 'window', 'development']
    if (!VALID_CATEGORIES.includes(m.category)) return null

    // I-08：权限必须是已知枚举，未知权限不静默放行
    const permissions = m.permissions ?? []
    if (!Array.isArray(permissions) || !permissions.every(isPluginPermission)) return null
    return {
      id: String(m.id),
      name: String(m.name),
      version: String(m.version),
      category: m.category,
      entry: String(m.entry),
      description: m.description ? String(m.description) : undefined,
      permissions,
      formats: Array.isArray(m.formats) ? m.formats.map((f) => f.toLowerCase()) : []
    }
  } catch {
    return null
  }
}

function listPluginDirs(root: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const name of readdirSync(root)) {
    const p = join(root, name)
    try {
      if (statSync(p).isDirectory()) out.push(p)
    } catch {
      /* ignore */
    }
  }
  return out
}

export class PluginService {
  constructor(
    private readonly userDataPath?: string,
    private readonly prefs: Pick<PrefRepository, 'get' | 'set'> = prefRepository,
    private readonly builtinRoot?: string
  ) {}

  private get root(): string {
    return this.userDataPath ?? join(app.getPath('userData'), PLUGIN_ROOT)
  }

  /**
   * 内置插件目录（打包后 = resources/plugins，extraResources 带入）。
   *
   * 开发态不能只信 app.getAppPath()：它返回的是主入口所在目录——
   * `pnpm dev` 下是仓库根，而 `electron out/main/index.js` / `electron-vite preview`
   * 下是 out/main，于是内置插件市场整个扫空。按候选顺序取第一个真实存在的目录。
   */
  private get builtin(): string {
    if (this.builtinRoot) return this.builtinRoot
    const candidates = app.isPackaged
      ? [join(process.resourcesPath, PLUGIN_ROOT)]
      : [
          join(app.getAppPath(), PLUGIN_ROOT),
          join(process.cwd(), PLUGIN_ROOT),
          // out/main 或 out/ 启动时回到仓库根
          join(__dirname, '..', '..', '..', PLUGIN_ROOT),
          join(__dirname, '..', '..', PLUGIN_ROOT)
        ]
    const hit = candidates.find((p) => existsSync(p))
    return hit ?? join(app.getAppPath(), PLUGIN_ROOT)
  }

  getExtraDir(): string {
    return this.prefs.get(EXTRA_DIR_PREF) ?? ''
  }

  setExtraDir(dir: string): void {
    this.prefs.set(EXTRA_DIR_PREF, dir.trim().replace(/\/+$/, ''))
  }

  /** 扫描全部插件目录（默认 + 自定义），返回解析成功的插件列表 */
  list(): InstalledPlugin[] {
    const roots = [this.root]
    const extra = this.getExtraDir()
    if (extra) roots.push(extra)
    const out: InstalledPlugin[] = []
    const seen = new Set<string>()
    for (const root of roots) {
      for (const dir of listPluginDirs(root)) {
        const m = parseManifest(dir)
        if (!m || seen.has(m.id)) continue
        seen.add(m.id)
        out.push({ ...m, formats: m.formats ?? [], dir })
      }
    }
    return out
  }

  /** 市场：内置插件清单（仓库 plugins/ 或打包资源） */
  listBuiltin(): InstalledPlugin[] {
    const out: InstalledPlugin[] = []
    for (const dir of listPluginDirs(this.builtin)) {
      const m = parseManifest(dir)
      if (m) out.push({ ...m, formats: m.formats ?? [], dir })
    }
    return out
  }

  /** 安装内置插件 → userData/plugins/<id>/（已存在则跳过） */
  installBuiltin(id: string): { ok: boolean; error?: string } {
    const builtin = this.listBuiltin().find((p) => p.id === id)
    if (!builtin) return { ok: false, error: `builtin plugin not found: ${id}` }
    const target = join(this.root, id)
    if (existsSync(target)) return { ok: false, error: 'already installed' }
    try {
      cpSync(builtin.dir, target, { recursive: true })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /** 启停：pref 键缺失 = 启用（存量兼容，D-025） */
  isEnabled(id: string): boolean {
    return this.prefs.get(ENABLED_PREF_PREFIX + id) !== 'false'
  }

  setEnabled(id: string, enabled: boolean): { ok: boolean; error?: string } {
    if (!this.list().some((p) => p.id === id)) return { ok: false, error: `插件不存在: ${id}` }
    this.prefs.set(ENABLED_PREF_PREFIX + id, enabled ? 'true' : 'false')
    return { ok: true }
  }

  /** 中心面板视图：userData 安装件 + extraDir 开发者件，带 enabled 与来源 */
  listAll(): ManagedPlugin[] {
    const builtinIds = new Set(this.listBuiltin().map((p) => p.id))
    const extra = this.getExtraDir()
    const out: ManagedPlugin[] = []
    const seen = new Set<string>()
    const push = (dir: string, source: ManagedPlugin['source']): void => {
      const m = parseManifest(dir)
      if (!m || seen.has(m.id)) return
      seen.add(m.id)
      out.push({ ...m, formats: m.formats ?? [], dir, enabled: this.isEnabled(m.id), source })
    }
    for (const dir of listPluginDirs(this.root)) {
      const id = parseManifest(dir)?.id ?? ''
      push(dir, builtinIds.has(id) ? 'builtin' : 'imported')
    }
    if (extra) for (const dir of listPluginDirs(extra)) push(dir, 'dev')
    return out
  }

  /** 卸载：只删 userData/plugins 安装件（extraDir 开发者目录与内置原件不归卸载管）；幂等 */
  uninstall(id: string): { ok: boolean; error?: string } {
    const installed = this.list().find((p) => p.id === id)
    if (!installed) return { ok: false, error: `插件不存在或未安装: ${id}` }
    const resolvedDir = resolve(installed.dir)
    if (!resolvedDir.startsWith(resolve(this.root) + sep))
      return { ok: false, error: '该插件来自开发者目录，请在设置中移除自定义目录或手动删除' }
    try {
      rmSync(resolvedDir, { recursive: true, force: true })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /**
   * 导入 .leafplugin（zip）：解到临时目录 → manifest/entry 校验 → 同 id 冲突检查 →
   * 落 userData/plugins/<id>/。zip slip（entry 逃逸目标目录）整包拒绝。
   * 同 id 已装 P1 拒绝（版本覆盖升级属 P3，spec §2.5）。
   */
  async importPlugin(
    zipPath: string,
    expectedSha256?: string,
    allowUntrusted = false
  ): Promise<{ ok: boolean; id?: string; error?: string }> {
    if (!existsSync(zipPath)) return { ok: false, error: '插件包不存在' }
    const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex')
    if (expectedSha256 && expectedSha256 !== sha256) {
      return { ok: false, error: '插件包在确认后发生变化（SHA256 不一致），已拒绝安装' }
    }
    const tempDir = join(this.root, `.import-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      mkdirSync(tempDir, { recursive: true })
      const extractRes = await this.extractPluginZip(zipPath, tempDir)
      if (!extractRes.ok) return { ok: false, error: extractRes.error }
      const m = parseManifest(tempDir)
      if (!m) return { ok: false, error: '包内 manifest.json 缺失或非法' }
      if (
        m.entry.includes('..') ||
        resolve(tempDir, m.entry).startsWith(resolve(tempDir) + sep) === false
      )
        return { ok: false, error: `入口文件路径非法: ${m.entry}` }
      if (!existsSync(join(tempDir, m.entry)))
        return { ok: false, error: `入口文件缺失: ${m.entry}` }

      const sig = readSignatureInfo(zipPath, sha256)
      if (sig.status === 'invalid') return { ok: false, error: sig.error ?? '插件签名无效' }
      const knownFingerprint = sig.publisher
        ? this.prefs.get(PUBLISHER_PREF_PREFIX + sig.publisher)
        : null
      const publisherKnown = !!sig.fingerprint && knownFingerprint === sig.fingerprint
      if (knownFingerprint && sig.fingerprint && knownFingerprint !== sig.fingerprint) {
        return {
          ok: false,
          error: `发布者「${sig.publisher}」密钥已变化，拒绝安装（可能是仿冒包）`
        }
      }
      if (sig.status === 'unsigned' && !allowUntrusted) {
        return { ok: false, error: '插件未签名，来源未知；需要显式确认后才能安装' }
      }
      if (sig.status === 'verified' && !publisherKnown && !allowUntrusted) {
        return { ok: false, error: '首次使用该发布者签名；需要显式确认后才能安装' }
      }

      mkdirSync(this.root, { recursive: true })
      const target = join(this.root, m.id)
      // C1 双保险：id 校验之后仍断言落点在 root 内（不信任上游单层防线）
      if (!resolve(target).startsWith(resolve(this.root) + sep))
        return { ok: false, error: '插件 id 非法（解析后越出插件目录）' }
      if (existsSync(target)) return { ok: false, error: '已安装同 id 插件，请先卸载后再导入' }
      cpSync(tempDir, target, { recursive: true })
      if (sig.fingerprint && sig.publisher) {
        this.prefs.set(PUBLISHER_PREF_PREFIX + sig.publisher, sig.fingerprint)
      }
      return { ok: true, id: m.id }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  }

  /**
   * 解包 zip 到 destDir；zip slip（entry 路径逃逸 destDir）整包拒绝。
   * 审查 2026-12-17：下载侧有字节上限，但解包侧此前不设限——
   * 构造包可声明/解出超大体积（zip bomb）撑满磁盘，这里按条目数 + 解压总量双上限拒绝。
   */
  private extractPluginZip(
    zipPath: string,
    destDir: string
  ): Promise<{ ok: boolean; error?: string }> {
    return new Promise((settle) => {
      yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zip) => {
        if (err || !zip) {
          settle({ ok: false, error: '插件包损坏或不是有效的 zip' })
          return
        }
        const safeRoot = resolve(destDir) + sep
        let failed: string | null = null
        let entryCount = 0
        let totalBytes = 0
        const abort = (message: string): void => {
          if (failed) return
          failed = message
          zip.close()
          settle({ ok: false, error: message })
        }
        zip.on('entry', (entry: yauzl.Entry) => {
          if (failed) return
          const name = entry.fileName
          if (name.endsWith('/')) {
            zip.readEntry()
            return
          }
          if (
            name.includes('\0') ||
            name.includes('..') ||
            resolve(destDir, name).startsWith(safeRoot) === false
          ) {
            abort(`包内含不安全的路径: ${name}`)
            return
          }
          entryCount += 1
          totalBytes += entry.uncompressedSize
          if (entryCount > PLUGIN_ZIP_MAX_ENTRIES) {
            abort(`插件包条目数超过上限（${PLUGIN_ZIP_MAX_ENTRIES}）`)
            return
          }
          if (totalBytes > PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES) {
            abort(
              `插件包解压后体积超过上限（${PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB）`
            )
            return
          }
          zip.openReadStream(entry, (serr, stream) => {
            if (serr || !stream) {
              abort('包内条目无法读取')
              return
            }
            const target = resolve(destDir, name)
            mkdirSync(dirname(target), { recursive: true })
            const out = createWriteStream(target)
            let written = 0
            out.on('close', () => zip.readEntry())
            out.on('error', () => abort('解包写盘失败'))
            // 清单里的 uncompressedSize 可能作假：按实际流过的字节再兜一次底
            stream.on('data', (chunk: Buffer) => {
              written += chunk.length
              if (written > PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES) {
                out.destroy()
                abort(
                  `插件包解压后体积超过上限（${PLUGIN_ZIP_MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB）`
                )
              }
            })
            // I2：读流（inflate）出错必须有人接——无监听的 'error' 事件是未捕获异常，
            // 损坏/构造的包可以击穿主进程
            stream.on('error', (streamErr) => {
              out.destroy()
              abort(`包内条目解压失败: ${(streamErr as Error).message}`)
            })
            stream.pipe(out)
          })
        })
        zip.on('end', () => {
          if (!failed) settle({ ok: true })
        })
        zip.on('error', () => settle({ ok: false, error: '插件包损坏或不是有效的 zip' }))
        // lazyEntries 起泵：注册完监听后必须先读一条，entry/end 事件才会开始流动
        zip.readEntry()
      })
    })
  }

  /**
   * 两段式导入第一段：解包到临时目录解析 manifest 后即弃（不落盘），
   * 回传安装确认所需的元数据。校验口径与 importPlugin 完全一致。
   */
  async inspectPlugin(zipPath: string): Promise<{
    ok: boolean
    error?: string
    meta?: {
      id: string
      name: string
      version: string
      category: PluginCategory
      description?: string
      permissions: string[]
      /** I-09：插件包文件哈希，安装确认时展示，便于用户核对来源 */
      sha256: string
      /** I-09：签名状态与发布者（未签名包仍需用户二次确认） */
      signature: 'verified' | 'unsigned'
      publisher?: string
      fingerprint?: string
      publisherKnown?: boolean
    }
  }> {
    if (!existsSync(zipPath)) return { ok: false, error: '插件包不存在' }
    const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex')
    const tempDir = join(this.root, `.inspect-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      mkdirSync(tempDir, { recursive: true })
      const extractRes = await this.extractPluginZip(zipPath, tempDir)
      if (!extractRes.ok) return { ok: false, error: extractRes.error }
      const m = parseManifest(tempDir)
      if (!m) return { ok: false, error: '包内 manifest.json 缺失或非法' }
      if (
        m.entry.includes('..') ||
        resolve(tempDir, m.entry).startsWith(resolve(tempDir) + sep) === false
      )
        return { ok: false, error: `入口文件路径非法: ${m.entry}` }
      if (!existsSync(join(tempDir, m.entry)))
        return { ok: false, error: `入口文件缺失: ${m.entry}` }
      const sig = readSignatureInfo(zipPath, sha256)
      if (sig.status === 'invalid') return { ok: false, error: sig.error ?? '插件签名无效' }
      const knownFingerprint = sig.publisher
        ? this.prefs.get(PUBLISHER_PREF_PREFIX + sig.publisher)
        : null
      return {
        ok: true,
        meta: {
          id: m.id,
          name: m.name,
          version: m.version,
          category: m.category,
          description: m.description,
          permissions: m.permissions ?? [],
          sha256,
          signature: sig.status === 'verified' ? 'verified' : 'unsigned',
          publisher: sig.publisher,
          fingerprint: sig.fingerprint,
          publisherKnown: !!sig.fingerprint && knownFingerprint === sig.fingerprint
        }
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  }

  /**
   * M-06：从 https URL 下载 .leafplugin 到临时目录（不直接安装）。
   * 下载后仍走 inspectPlugin → 用户确认 → importPlugin，签名/哈希/权限口径完全一致。
   */
  async downloadPlugin(
    rawUrl: string,
    expectedSha256?: string
  ): Promise<{ ok: boolean; path?: string; sha256?: string; error?: string }> {
    const allowLocalhost = !app.isPackaged
    let current = String(rawUrl ?? '').trim()
    for (let hop = 0; hop <= PLUGIN_DOWNLOAD_MAX_REDIRECTS; hop++) {
      const checked = await assertPublicPluginUrl(current, { allowLocalhost })
      if (!checked.ok) return { ok: false, error: checked.error }
      let res: Response
      try {
        res = await fetch(checked.url, {
          redirect: 'manual',
          signal: AbortSignal.timeout(30_000),
          headers: { accept: 'application/zip, application/octet-stream' }
        })
      } catch (err) {
        return { ok: false, error: `下载失败：${(err as Error).message}` }
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location')
        await res.body?.cancel().catch(() => undefined)
        if (!location) return { ok: false, error: '重定向缺少 Location' }
        current = new URL(location, checked.url).toString()
        continue
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined)
        return { ok: false, error: `下载失败：HTTP ${res.status}` }
      }
      const body = await readBodyWithLimit(res.body, PLUGIN_DOWNLOAD_MAX_BYTES)
      if (!body.ok) return { ok: false, error: body.error }
      const sha256 = createHash('sha256').update(body.buf).digest('hex')
      if (expectedSha256 && expectedSha256 !== sha256) {
        return {
          ok: false,
          error: `SHA256 与 registry 不一致（期望 ${expectedSha256.slice(0, 12)}…）`
        }
      }
      try {
        const dir = join(app.getPath('temp'), 'leaf-plugin-downloads')
        mkdirSync(dir, { recursive: true })
        const zipPath = join(dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.leafplugin`)
        writeFileSync(zipPath, body.buf)
        await this.tryFetchSignature(current, zipPath, allowLocalhost)
        return { ok: true, path: zipPath, sha256 }
      } catch (err) {
        return { ok: false, error: `写入临时文件失败：${(err as Error).message}` }
      }
    }
    return { ok: false, error: `重定向超过 ${PLUGIN_DOWNLOAD_MAX_REDIRECTS} 次` }
  }

  /** 包旁分离签名 `<url>.sig`：有就带上给 inspectPlugin 验，404 不算错 */
  private async tryFetchSignature(
    packageUrl: string,
    zipPath: string,
    allowLocalhost: boolean
  ): Promise<void> {
    try {
      const sigUrl = new URL(packageUrl)
      sigUrl.pathname = `${sigUrl.pathname}.sig`
      const checked = validatePluginDownloadUrl(sigUrl.toString(), { allowLocalhost })
      if (!checked.ok) return
      const res = await fetch(checked.url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000)
      })
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined)
        return
      }
      const body = await readBodyWithLimit(res.body, 64 * 1024)
      if (body.ok) writeFileSync(`${zipPath}.sig`, body.buf)
    } catch {
      /* 签名是可选件；拿不到就按未签名走二次确认 */
    }
  }

  /**
   * M-06：拉静态 registry（JSON 数组或 `{ plugins: [...] }`）。
   * 只做发现与展示；安装仍逐条走 URL 下载 + 哈希校验 + 权限确认。
   */
  async fetchRegistry(rawUrl: string): Promise<{
    ok: boolean
    entries?: PluginRegistryEntry[]
    skipped?: number
    error?: string
  }> {
    const allowLocalhost = !app.isPackaged
    const checked = await assertPublicPluginUrl(rawUrl, { allowLocalhost })
    if (!checked.ok) return { ok: false, error: checked.error }
    let res: Response
    try {
      res = await fetch(checked.url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
        headers: { accept: 'application/json' }
      })
    } catch (err) {
      return { ok: false, error: `registry 拉取失败：${(err as Error).message}` }
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined)
      return { ok: false, error: `registry 拉取失败：HTTP ${res.status}` }
    }
    const body = await readBodyWithLimit(res.body, PLUGIN_REGISTRY_MAX_BYTES)
    if (!body.ok) return { ok: false, error: body.error }
    let parsed: unknown
    try {
      parsed = JSON.parse(body.buf.toString('utf-8'))
    } catch {
      return { ok: false, error: 'registry 不是合法 JSON' }
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { plugins?: unknown }).plugins)
        ? ((parsed as { plugins: unknown[] }).plugins as unknown[])
        : null
    if (!list) return { ok: false, error: 'registry 需要是数组或 { plugins: [...] }' }
    if (list.length > 200) return { ok: false, error: 'registry 条目超过 200 个上限' }
    const entries: PluginRegistryEntry[] = []
    const seen = new Set<string>()
    let skipped = 0
    const categories: PluginCategory[] = ['inspector', 'format', 'window', 'development']
    for (const item of list) {
      const row = item as Partial<PluginRegistryEntry>
      const id = typeof row.id === 'string' ? row.id.trim() : ''
      const name = typeof row.name === 'string' ? row.name.trim() : ''
      const version = typeof row.version === 'string' ? row.version.trim() : ''
      const url = typeof row.url === 'string' ? row.url.trim() : ''
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || !name || !version || !url) {
        skipped++
        continue
      }
      if (!validatePluginDownloadUrl(url, { allowLocalhost }).ok) {
        skipped++
        continue
      }
      if (seen.has(id)) {
        skipped++
        continue
      }
      seen.add(id)
      const permissions = Array.isArray(row.permissions)
        ? row.permissions.filter((p): p is string => typeof p === 'string' && isPluginPermission(p))
        : []
      entries.push({
        id,
        name,
        version,
        url,
        sha256: typeof row.sha256 === 'string' ? row.sha256 : undefined,
        description: typeof row.description === 'string' ? row.description : undefined,
        category: categories.includes(row.category as PluginCategory)
          ? (row.category as PluginCategory)
          : undefined,
        permissions
      })
    }
    return { ok: true, entries, skipped }
  }

  /**
   * M-07：插件 host API 审计。每次调用（含被拒绝的）写一行 JSONL，
   * 落 userData/plugin-audit.log；超过 2MB 轮转为 .1（只留一代，防无限增长）。
   * 日志不阻塞调用方：写失败只返回错误，不抛给插件。
   */
  audit(
    pluginId: string,
    method: string,
    allowed: boolean,
    detail = ''
  ): { ok: boolean; error?: string } {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pluginId)) return { ok: false, error: 'id 非法' }
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(method)) return { ok: false, error: 'method 非法' }
    const dir = this.userDataPath ?? app.getPath('userData')
    const logPath = join(dir, 'plugin-audit.log')
    const line =
      JSON.stringify({
        at: new Date().toISOString(),
        plugin: pluginId,
        method,
        allowed: allowed === true,
        detail: String(detail).slice(0, 500)
      }) + '\n'
    try {
      mkdirSync(dir, { recursive: true })
      if (existsSync(logPath) && statSync(logPath).size > 2 * 1024 * 1024) {
        renameSync(logPath, `${logPath}.1`)
      }
      appendFileSync(logPath, line, 'utf-8')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /** 读插件内文件（限定在插件目录内：防路径穿越 + 反符号链接 + 大小上限） */
  readAsset(
    pluginId: string,
    relativePath: string
  ): { ok: true; content: string } | { ok: false; error: string } {
    if (relativePath.includes('\0')) return { ok: false, error: 'invalid path' }
    const plugin = this.list().find((p) => p.id === pluginId)
    if (!plugin) return { ok: false, error: `plugin not found: ${pluginId}` }
    const target = resolve(plugin.dir, relativePath)
    // 前缀边界：target 必须严格在 plugin.dir 内（`a` 前缀不应放行 `ab`）
    if (target !== plugin.dir && !target.startsWith(plugin.dir + sep)) {
      return { ok: false, error: 'invalid path' }
    }
    try {
      // 代码审查 P0-2：反符号链接逃逸。
      // 1) 目标本身是软链 → 拒绝；2) 真实目标必须落在真实插件目录内。
      // 注意：不能直接比较 target === realpath(target)——macOS 上 /var → /private/var
      // 是系统软链，正常路径也会被误判。必须两端都 realpath 后再比前缀。
      if (lstatSync(target).isSymbolicLink()) return { ok: false, error: 'symlink denied' }
      const realDir = realpathSync(plugin.dir)
      const realTarget = realpathSync(target)
      if (realTarget !== realDir && !realTarget.startsWith(realDir + sep)) {
        return { ok: false, error: 'symlink denied' }
      }
      if (!statSync(target).isFile()) return { ok: false, error: 'not a file' }
      // 与 photos:readTextFile 对齐的 512KB 上限，防大文件整块读入跨 IPC 传输
      if (statSync(target).size > 512 * 1024) return { ok: false, error: 'file too large' }
      return { ok: true, content: readFileSync(target, 'utf-8') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }
}

export const pluginService = new PluginService()
