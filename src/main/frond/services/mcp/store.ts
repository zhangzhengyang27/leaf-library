/**
 * Frond · MCP 服务器配置与 IPC（P-4②）
 *
 * 配置存在 pref_preferences('mcp.servers')。这份配置是**在本机执行命令的清单**，
 * 所以清洗从严、且渲染端只能按 id 操作已存配置：
 * IPC 的 setServers 虽接受完整配置（设置页表单链路如此），但 spawn 前有差分
 * 确认闸兜底——配置自上次用户确认（mcp.confirmedServers）后有变动时，连接弹
 * 系统级模态列出差分，拒绝即不启动任何进程（B40，纯逻辑见 mcpConfirm.ts）。
 */
import { BrowserWindow, dialog, safeStorage } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { frondPreferencesService } from '../FrondPreferencesService'
import { safeHandle } from '../../../ipc/utils'
import { callToolOnServer, connectServer, serverViews, stopServer, stopAllServers } from './client'
import { coerceToolArgs, toolArgSpecs, type McpTool } from './protocol'
import { confirmMcpConfigChange, diffServers, serversHash } from './mcpConfirm'
import { resolveMcpToolPolicy } from './policy'
import type { McpCallResult, McpServerView } from './client'
import type { McpToolArg, McpToolCommand } from '../../../../shared/frond/mcp'

const MCP_PREF_KEY = 'mcp.servers'
/** 工具清单缓存（P-4②「工具进根搜索」）：见下方 readToolCache 的理由 */
const TOOL_CACHE_PREF_KEY = 'mcp.toolCache'
const MAX_SERVERS = 12
const MAX_ARGS = 32
/** 进命令表的工具总数上限：一个服务器动辄上百个工具，胶囊不是工具目录 */
const MAX_TOOL_COMMANDS = 200
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/

export type { McpServerConfig } from './types'
import type { McpServerConfig } from './types'
import { log } from '../LogService'
import type {
  McpOverview,
  McpServerPublic,
  McpToolAnnotations,
  McpToolPolicy,
  McpToolPolicyConfig
} from '../../../../shared/frond/wire/mcp'
export type {
  McpOverview,
  McpServerPublic,
  McpToolSummary
} from '../../../../shared/frond/wire/mcp'

/** 返回给渲染端的配置形态 */

/**
 * 命令表监听（P-2④ 之前先补上的一格）：在设置页连上服务器 / 改了配置之后，
 * 胶囊里的工具行要**立刻**跟着变，而不是「收起再唤起才有」。
 * 与插件表那条推送同一个道理；用回调注入而不是让 service 去 import 启动器窗口模块。
 */
let onTableChanged: (() => void) | null = null

export function setMcpTableChangedListener(fn: () => void): void {
  onTableChanged = fn
}

function notifyTableChanged(): void {
  try {
    onTableChanged?.()
  } catch (e) {
    // 批 7b 空 catch 清账（原注释：推送失败不该让保存/连接本身变成失败：界面下一次唤起照样会重拉）
    log.debug('store', '推送失败不该让保存/连接本身变成失败：界面下一次唤起照样会重拉', e)
  }
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * 含空格的 command 是否是一个真实存在的文件。
 * 不能只看「有没有空格」：Windows 的 `C:\Program Files\nodejs\node.exe` 是合法
 * 可执行文件，而 `node server.js` 是把参数塞进 command（不开 shell 时找不到）。
 * 两者用文件存在性区分，且只放行普通文件，不把目录当命令。
 */
function isExistingCommandFile(command: string): boolean {
  try {
    return existsSync(command) && statSync(command).isFile()
  } catch {
    return false
  }
}

function sanitizeMcpToolPolicy(raw: unknown): McpToolPolicyConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as { default?: unknown; tools?: unknown }
  const out: McpToolPolicyConfig = {}
  if (r.default === 'allow' || r.default === 'ask' || r.default === 'disable') {
    out.default = r.default
  }
  if (r.tools && typeof r.tools === 'object' && !Array.isArray(r.tools)) {
    const tools: Record<string, McpToolPolicy> = {}
    for (const [k, v] of Object.entries(r.tools as Record<string, unknown>)) {
      if (Object.keys(tools).length >= 200) break
      if (!k || k.length > 100) continue
      if (v === 'allow' || v === 'ask' || v === 'disable') tools[k] = v
    }
    if (Object.keys(tools).length > 0) out.tools = tools
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** HTTP 头清洗：只留合法名/值，禁 CRLF，挡住 Host/Content-Length 这类由 fetch 自己管的头 */
function sanitizeMcpHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= 16) break
    if (!/^[A-Za-z0-9-]{1,64}$/.test(k)) continue
    if (typeof v !== 'string' || /[\r\n]/.test(v) || v.length > 4000) continue
    if (/^(host|content-length|connection)$/i.test(k)) continue
    out[k] = v
  }
  return out
}

/**
 * 清洗外部输入的配置数组（纯函数）：非法条目逐条剔除，不整体失败。
 * 剔除原因不静默：返回值里带上，界面直接显示「第 N 条被拒：原因」。
 */
export function sanitizeMcpServers(raw: unknown): {
  servers: McpServerConfig[]
  rejected: Array<{ index: number; reason: string }>
} {
  const servers: McpServerConfig[] = []
  const rejected: Array<{ index: number; reason: string }> = []
  if (!Array.isArray(raw)) return { servers, rejected: [{ index: -1, reason: '不是数组' }] }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (servers.length >= MAX_SERVERS) {
      rejected.push({ index, reason: `超过 ${MAX_SERVERS} 个上限` })
      return
    }
    if (!item || typeof item !== 'object') {
      rejected.push({ index, reason: '不是对象' })
      return
    }
    const e = item as Record<string, unknown>
    const id = str(e.id, 32).toLowerCase()
    if (!ID_RE.test(id)) {
      rejected.push({ index, reason: 'id 非法（小写字母数字-_，1-32 位）' })
      return
    }
    if (seen.has(id)) {
      rejected.push({ index, reason: `id 重复：${id}` })
      return
    }
    const transport = e.transport === 'http' ? 'http' : 'stdio'
    const command = str(e.command, 400)
    let url = ''
    let headers: Record<string, string> = {}
    if (transport === 'http') {
      url = str(e.url, 2000)
      let parsed: URL | null = null
      try {
        parsed = new URL(url)
      } catch {
        parsed = null
      }
      if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
        rejected.push({ index, reason: 'HTTP 传输需要合法的 http(s) URL' })
        return
      }
      if (parsed.username || parsed.password) {
        rejected.push({ index, reason: 'URL 不允许内嵌凭据，请用 headers' })
        return
      }
      headers = sanitizeMcpHeaders(e.headers)
    } else {
      if (!command) {
        rejected.push({ index, reason: 'command 为空' })
        return
      }
      if (/[\n\r]/.test(command) || (command.includes(' ') && !isExistingCommandFile(command))) {
        // 带空格的 command 既可能是 Windows 下合法的可执行文件路径，也可能是把
        // 「命令 + 参数」整串塞进 command。我们不开 shell，后者只会变成一个找不到
        // 的可执行文件名；用文件存在性区分，存在即放行，否则拒收并说明。
        rejected.push({ index, reason: 'command 只能是可执行文件本身，参数放 args' })
        return
      }
    }
    const args = (Array.isArray(e.args) ? e.args : [])
      .map((a) => (typeof a === 'string' ? a.slice(0, 400) : ''))
      .filter((a) => a !== '')
      .slice(0, MAX_ARGS)
    const env: Record<string, string> = {}
    if (e.env && typeof e.env === 'object' && !Array.isArray(e.env)) {
      for (const [k, v] of Object.entries(e.env as Record<string, unknown>)) {
        if (Object.keys(env).length >= 16) break
        if (typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k))
          env[k] = v.slice(0, 2000)
      }
    }
    seen.add(id)
    const toolPolicy = sanitizeMcpToolPolicy(e.toolPolicy)
    servers.push({
      id,
      label: str(e.label, 60) || id,
      command,
      args,
      env,
      enabled: e.enabled !== false,
      transport,
      ...(transport === 'http' ? { url, headers } : {}),
      ...(toolPolicy ? { toolPolicy } : {})
    })
  })
  return { servers, rejected }
}

function canEncryptStore(): boolean {
  try {
    return (
      typeof safeStorage?.isEncryptionAvailable === 'function' &&
      safeStorage.isEncryptionAvailable()
    )
  } catch {
    return false
  }
}

/**
 * 安全存储编码：环境变量/HTTP 头可能带 token 或 API Key，落盘前用系统密钥环加密。
 * 系统不支持密钥环时退回明文（与 ClipServer 同口径），保证功能可用。
 */
function encodeMcpStoreValue(json: string): string {
  if (!canEncryptStore()) return json
  try {
    return `enc:v1:${safeStorage.encryptString(json).toString('base64')}`
  } catch {
    return json
  }
}

function decodeMcpStoreValue(raw: string): string {
  if (!raw.startsWith('enc:v1:')) return raw
  if (!canEncryptStore()) return ''
  try {
    return safeStorage.decryptString(Buffer.from(raw.slice('enc:v1:'.length), 'base64'))
  } catch {
    return ''
  }
}

export function readMcpServers(): McpServerConfig[] {
  const raw = frondPreferencesService.get(MCP_PREF_KEY)
  if (!raw) return []
  try {
    const json = decodeMcpStoreValue(raw)
    return json ? sanitizeMcpServers(JSON.parse(json)).servers : []
  } catch {
    return []
  }
}

export function writeMcpServers(list: McpServerConfig[]): void {
  frondPreferencesService.set(MCP_PREF_KEY, encodeMcpStoreValue(JSON.stringify(list)))
}

/** 上次用户在系统模态里确认过的配置快照（B40 差分确认的对照基准） */
const CONFIRMED_PREF_KEY = 'mcp.confirmedServers'

export function readConfirmedMcpServers(): McpServerConfig[] {
  const raw = frondPreferencesService.get(CONFIRMED_PREF_KEY)
  if (!raw) return []
  try {
    const json = decodeMcpStoreValue(raw)
    return json ? sanitizeMcpServers(JSON.parse(json)).servers : []
  } catch {
    return []
  }
}

export function writeConfirmedMcpServers(list: McpServerConfig[]): void {
  frondPreferencesService.set(CONFIRMED_PREF_KEY, encodeMcpStoreValue(JSON.stringify(list)))
}

export function toPublic(cfg: McpServerConfig): McpServerPublic {
  const { env, headers, ...rest } = cfg
  return { ...rest, envKeys: Object.keys(env), headerKeys: Object.keys(headers ?? {}) }
}

/** 会话视图 + 配置（可缺省：残留会话没有配置）→ 渲染端一行 */
function summarize(view: McpServerView, cfg?: McpServerConfig): McpOverview['servers'][number] {
  const base: McpServerPublic = cfg
    ? toPublic(cfg)
    : {
        id: view.id,
        label: view.label,
        command: '',
        args: [],
        enabled: false,
        envKeys: [],
        headerKeys: []
      }
  return {
    ...base,
    status: view.status,
    tools: view.tools.map((t) => ({
      name: t.name,
      description: t.description,
      required: requiredOf(t.inputSchema)
    })),
    skipped: view.skipped,
    error: view.error,
    ...(view.errors ? { errors: view.errors } : {}),
    serverName: view.serverName
  }
}

function requiredOf(schema: Record<string, unknown> | undefined): string[] {
  const req = schema?.required
  return Array.isArray(req)
    ? req.filter((x): x is string => typeof x === 'string').slice(0, 16)
    : []
}

/** 汇总视图：配置顺序在前，未配置的残留会话在后 */
export function mcpOverview(): McpOverview {
  const configs = readMcpServers()
  const views = new Map(
    serverViews(configs.map((c) => ({ id: c.id, label: c.label }))).map((v) => [v.id, v])
  )
  const servers = configs.map((c) =>
    summarize(views.get(c.id) ?? { ...emptyView(c.id), label: c.label }, c)
  )
  const extras = [...views.keys()]
    .filter((id) => !configs.some((c) => c.id === id))
    .map((id) => summarize(views.get(id) ?? emptyView(id)))
  return { servers: [...servers, ...extras], rejected: [] }
}

function emptyView(id: string): McpServerView {
  return { id, label: id, status: 'stopped', tools: [], skipped: 0 }
}

/**
 * 保存配置。
 *
 * env 有一条容易踩的规则：渲染端读到的配置里**没有 env 值**（可能装着 token），
 * 所以界面回传的 JSON 通常不含 env——这时要沿用本机原值，
 * 否则「改个 label」就把凭据洗掉了。只有显式带 env 字段才替换。
 */
export function saveMcpServers(raw: unknown): {
  servers: McpServerPublic[]
  rejected: Array<{ index: number; reason: string }>
} {
  const { servers, rejected } = sanitizeMcpServers(raw)
  const previous = new Map(readMcpServers().map((s) => [s.id, s.env]))
  const providedHasEnv = new Set(
    Array.isArray(raw)
      ? raw
          .filter(
            (x): x is Record<string, unknown> =>
              !!x && typeof x === 'object' && 'env' in (x as object)
          )
          .map((x) =>
            (typeof (x as { id?: unknown }).id === 'string'
              ? (x as { id: string }).id
              : ''
            ).toLowerCase()
          )
      : []
  )
  for (const s of servers) {
    if (!providedHasEnv.has(s.id) && Object.keys(s.env).length === 0) {
      s.env = { ...(previous.get(s.id) ?? {}) }
    }
  }
  writeMcpServers(servers)
  // 配置一改，原来连着的会话全部停用：新列表里没有的 id 更不能留进程
  stopAllServers()
  pruneToolCache()
  notifyTableChanged()
  return { servers: servers.map(toPublic), rejected }
}

/** 只按已存配置的 id 连接：渲染端递不进 command */
export async function connectById(id: string): Promise<McpServerView> {
  const all = readMcpServers()
  const cfg = all.find((s) => s.id === id)
  if (!cfg) return { ...emptyView(id), status: 'error', error: '配置里没有这个服务器' }
  if (!cfg.enabled)
    return { ...emptyView(cfg.id), label: cfg.label, status: 'error', error: '该服务器已停用' }
  // B40 差分确认：配置自上次用户确认后有变动（或从未确认过）时，spawn 前弹
  // 系统模态列出差分；拒绝则不启动任何进程。E2E 旁路与 pluginConfirm 同口径
  const confirmed = readConfirmedMcpServers()
  if (
    process.env.FROND_E2E !== '1' &&
    process.env.LEAF_E2E !== '1' &&
    serversHash(all) !== serversHash(confirmed)
  ) {
    const allowed = await confirmMcpConfigChange(diffServers(all, confirmed))
    if (!allowed) {
      return {
        ...emptyView(cfg.id),
        label: cfg.label,
        status: 'error',
        error: 'MCP 配置变更未确认，已拒绝连接（重新连接可在弹窗中允许）'
      }
    }
    writeConfirmedMcpServers(all)
  }
  const view = await connectServer({
    id: cfg.id,
    command: cfg.command,
    args: cfg.args,
    env: cfg.env,
    ...(cfg.transport ? { transport: cfg.transport } : {}),
    ...(cfg.url ? { url: cfg.url } : {}),
    ...(cfg.headers ? { headers: cfg.headers } : {})
  })
  if (view.status === 'ready') {
    cacheTools(cfg, view.tools)
    // 工具清单是这一次连接才落进缓存的：不推一下，命令表要等到下次唤起才看得到
    notifyTableChanged()
  }
  return view
}

/* ── 工具清单缓存（P-4②「工具进根搜索」）───────────────────────────────────
 * 为什么要有这份缓存：连接是**用户在设置页点一下**才发生的，而搜索框每次唤起都要列命令。
 * 没有缓存只有两条路，两条都不能接受——① 开胶囊就 spawn 全部已启用的服务器
 * （每个都是一条常驻子进程，代价与「用户没打算用 MCP」完全不匹配）；
 * ② 只显示当前连着的（那多数时候搜索框里一个工具都没有，等于没做）。
 * 所以：**连上时把 tools/list 落到 pref，命令表读缓存，回车那一刻才按需真连接**。
 * 缓存只用于展示与排参数格，执行前一定按**活会话**的工具表再校验一遍（见 runMcpTool）。
 */

interface CachedTool {
  name: string
  description: string
  args: McpToolArg[]
  droppedArgs: number
  annotations?: McpToolAnnotations
}
type ToolCache = Record<string, { label: string; cachedAt: number; tools: CachedTool[] }>

function readToolCache(): ToolCache {
  const raw = frondPreferencesService.get(TOOL_CACHE_PREF_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: ToolCache = {}
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!ID_RE.test(id) || !v || typeof v !== 'object') continue
      const e = v as { label?: unknown; cachedAt?: unknown; tools?: unknown }
      if (!Array.isArray(e.tools)) continue
      out[id] = {
        label: typeof e.label === 'string' ? e.label.slice(0, 60) : id,
        cachedAt: typeof e.cachedAt === 'number' ? e.cachedAt : 0,
        tools: e.tools
          .slice(0, 100)
          .map(cacheTool)
          .filter((t): t is CachedTool => !!t)
      }
    }
    return out
  } catch {
    return {}
  }
}

/** 逐条清洗缓存里的一条工具（缓存是**我们自己**写进去的，但存储层不是可信边界） */
function sanitizeAnnotations(raw: unknown): McpToolAnnotations | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const a = raw as { readOnlyHint?: unknown; destructiveHint?: unknown }
  const out: McpToolAnnotations = {}
  if (a.readOnlyHint === true) out.readOnlyHint = true
  if (a.destructiveHint === true) out.destructiveHint = true
  return out.readOnlyHint || out.destructiveHint ? out : undefined
}

function cacheTool(raw: unknown): CachedTool | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as {
    name?: unknown
    description?: unknown
    args?: unknown
    droppedArgs?: unknown
    annotations?: unknown
  }
  if (typeof t.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(t.name)) return null
  const args = Array.isArray(t.args)
    ? t.args
        .map((a): McpToolArg | null => {
          if (!a || typeof a !== 'object') return null
          const s = a as {
            name?: unknown
            type?: unknown
            description?: unknown
            required?: unknown
          }
          if (typeof s.name !== 'string' || !s.name) return null
          if (
            s.type !== 'string' &&
            s.type !== 'number' &&
            s.type !== 'integer' &&
            s.type !== 'boolean'
          )
            return null
          return {
            name: s.name.slice(0, 64),
            type: s.type,
            description: typeof s.description === 'string' ? s.description.slice(0, 200) : '',
            required: s.required === true
          }
        })
        .filter((x): x is McpToolArg => !!x)
        .slice(0, 6)
    : []
  const annotations = sanitizeAnnotations(t.annotations)
  return {
    name: t.name,
    description: typeof t.description === 'string' ? t.description.slice(0, 300) : '',
    args,
    droppedArgs: typeof t.droppedArgs === 'number' ? Math.max(0, Math.floor(t.droppedArgs)) : 0,
    ...(annotations ? { annotations } : {})
  }
}

function writeToolCache(cache: ToolCache): void {
  frondPreferencesService.set(TOOL_CACHE_PREF_KEY, JSON.stringify(cache))
}

/** 连接成功后落缓存；tools 是那份**未裁剪**的协议结果，这里就地算参数表 */
export function cacheTools(cfg: { id: string; label: string }, tools: McpTool[]): void {
  const cache = readToolCache()
  cache[cfg.id] = {
    label: cfg.label.slice(0, 60),
    cachedAt: Date.now(),
    tools: tools.slice(0, 100).map((t) => {
      const { args, dropped } = toolArgSpecs(t.inputSchema)
      const annotations = sanitizeAnnotations(t.annotations)
      return {
        name: t.name,
        description: t.description.slice(0, 300),
        args,
        droppedArgs: dropped,
        ...(annotations ? { annotations } : {})
      }
    })
  }
  writeToolCache(cache)
}

/** 缓存跟着配置走：配置里没了的 id，缓存与进程一起清 */
function pruneToolCache(): void {
  const ids = new Set(readMcpServers().map((s) => s.id))
  const cache = readToolCache()
  const kept: ToolCache = {}
  for (const [id, v] of Object.entries(cache)) if (ids.has(id)) kept[id] = v
  writeToolCache(kept)
}

/**
 * 命令表：缓存里、且服务器**处于启用状态**的那些工具。
 * 停用的一律不出（搜索框里摆一条回车必失败的行是噪音，不是功能）。
 */
/** 单测用的读缓存出口：断言「缓存里到底剩了谁」，不去猜 pref 的序列化形状 */
export function readToolCacheForTest(): Record<string, unknown> {
  return readToolCache()
}

export function mcpToolCommands(): McpToolCommand[] {
  const enabled = new Map(readMcpServers().map((s) => [s.id, s]))
  const out: McpToolCommand[] = []
  for (const [id, entry] of Object.entries(readToolCache())) {
    const cfg = enabled.get(id)
    if (!cfg || !cfg.enabled) continue
    for (const t of entry.tools) {
      const policy = resolveMcpToolPolicy(cfg, t.name, t.annotations)
      if (policy === 'disable') continue
      if (out.length >= MAX_TOOL_COMMANDS) break
      out.push({
        serverId: id,
        serverLabel: cfg.label || entry.label,
        tool: t.name,
        description: t.description,
        args: t.args,
        droppedArgs: t.droppedArgs,
        policy
      })
    }
  }
  return out
}

/**
 * 从搜索框跑一个工具：认 id + 工具名，别的都不认。
 *
 * 两条门槛：
 * - 没连着就先连（**回车那一刻**才 spawn，而不是每次唤起胶囊）；
 * - 工具名必须出现在**活会话**的工具表里才发出去——缓存可能已经过期（服务器改了工具名），
 *   按缓存放行就等于让渲染端拿任意字符串去调 tools/call。
 * 参数按活会话那份 schema 定型（coerceToolArgs 只认 schema 里列出的键，多余的键丢掉）。
 */
export async function runMcpTool(
  id: string,
  tool: string,
  args: Record<string, string>
): Promise<McpCallResult> {
  const fail = (error: string): McpCallResult => ({ ok: false, text: '', ignoredContent: 0, error })
  const cfg = readMcpServers().find((s) => s.id === id)
  if (!cfg) return fail('配置里没有这个服务器')
  if (!cfg.enabled) return fail('该服务器已停用')
  let view = serverViews([{ id: cfg.id, label: cfg.label }]).find((v) => v.id === id)
  if (!view || view.status !== 'ready') view = await connectById(id)
  if (!view || view.status !== 'ready') return fail(view?.error ?? '连接失败')
  const live = view.tools.find((t) => t.name === tool)
  if (!live) return fail(`服务器上没有工具「${tool}」（可能已改名），去 MCP 设置页重连一次`)
  const policy = resolveMcpToolPolicy(cfg, tool, live.annotations)
  if (policy === 'disable') return fail(`工具「${tool}」已被策略禁用`)
  if (policy === 'ask') {
    const detailArgs = JSON.stringify(args ?? {}, null, 2).slice(0, 600)
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const opts = {
      type: 'question' as const,
      title: '确认执行 MCP 工具',
      message: `${cfg.label || cfg.id} · ${tool}`,
      detail: `参数：\n${detailArgs}\n\n该工具需要人工确认后才会执行（可在 设置 › MCP 工具 调整工具策略）。`,
      buttons: ['取消', '允许执行'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }
    const res = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
    if (res.response !== 1) return fail('已取消执行')
  }
  return callToolOnServer(id, tool, coerceToolArgs(toolArgSpecs(live.inputSchema).args, args ?? {}))
}

export function registerMcpIpc(): void {
  safeHandle('mcp:overview', () => mcpOverview())
  safeHandle('mcp:setServers', (_e, raw: unknown) => {
    const servers = (raw as { servers?: unknown })?.servers
    const res = saveMcpServers(servers)
    notifyTableChanged()
    return res
  })
  safeHandle('mcp:connect', async (_e, raw: unknown) => {
    const id = (raw as { id?: unknown })?.id
    const view = await connectById(String(id ?? ''))
    if (view.status === 'ready') notifyTableChanged()
    return view
  })
  safeHandle('mcp:stop', (_e, raw: unknown) => {
    const id = (raw as { id?: unknown })?.id
    stopServer(String(id ?? ''))
    return true
  })
  safeHandle('mcp:callTool', (_e, raw: unknown) => {
    const o = (raw ?? {}) as { id?: unknown; tool?: unknown; args?: unknown }
    return callToolOnServer(
      String(o.id ?? ''),
      String(o.tool ?? ''),
      o.args && typeof o.args === 'object' ? (o.args as Record<string, unknown>) : {}
    )
  })
  safeHandle('mcp:toolCommands', () => mcpToolCommands())
  safeHandle('mcp:runTool', (_e, raw: unknown) => {
    const o = (raw ?? {}) as { id?: unknown; tool?: unknown; args?: unknown }
    const args = o.args && typeof o.args === 'object' ? (o.args as Record<string, string>) : {}
    return runMcpTool(String(o.id ?? ''), String(o.tool ?? ''), args)
  })
}

export { stopAllServers as stopAllMcpServers }
