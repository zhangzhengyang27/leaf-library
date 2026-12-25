/**
 * 网络代理设置（应用级，userData/proxy.json）。
 * 支持跟随系统 / 不使用代理 / 自定义 HTTP(S)/SOCKS5，作用于 Chromium 默认会话与内置迷你浏览器。
 */
export type ProxyMode = 'system' | 'direct' | 'custom'
export type ProxyProtocol = 'http' | 'https' | 'socks5'

export interface ProxySettings {
  mode: ProxyMode
  protocol: ProxyProtocol
  host: string
  port: number
  /** 绕过代理的主机列表，逗号/分号/空白分隔，支持 <local> 与通配符 */
  bypass: string
}

export interface ProxySettingsSetResult {
  ok: boolean
  error?: string
  settings: ProxySettings
}

/** 与 Electron session.setProxy 的 ProxyConfig 同形（纯数据，便于单测） */
export interface ProxyConfigLike {
  mode: 'system' | 'direct' | 'fixed_servers'
  proxyRules?: string
  proxyBypassRules?: string
}

export const DEFAULT_PROXY_SETTINGS: ProxySettings = {
  mode: 'system',
  protocol: 'http',
  host: '',
  port: 7890,
  bypass: ''
}

const MODES: readonly ProxyMode[] = ['system', 'direct', 'custom']
const PROTOCOLS: readonly ProxyProtocol[] = ['http', 'https', 'socks5']

export function normalizeProxySettings(raw: unknown): ProxySettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
  // 缺失或模式无法识别视为损坏配置，整体回退默认
  if (!src || !MODES.includes(src.mode as ProxyMode)) return { ...DEFAULT_PROXY_SETTINGS }
  const mode = src.mode as ProxyMode
  const protocol = PROTOCOLS.includes(src.protocol as ProxyProtocol)
    ? (src.protocol as ProxyProtocol)
    : 'http'
  const host = typeof src.host === 'string' ? src.host.trim() : ''
  const rawPort = src.port === undefined ? DEFAULT_PROXY_SETTINGS.port : Number(src.port)
  const port = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 0
  const bypass = typeof src.bypass === 'string' ? src.bypass.trim() : ''
  return { mode, protocol, host, port, bypass }
}

export function validateProxySettings(settings: ProxySettings): string | null {
  if (!MODES.includes(settings.mode)) return '无效的代理模式'
  if (settings.mode !== 'custom') return null
  if (!PROTOCOLS.includes(settings.protocol)) return '无效的代理协议'
  if (!settings.host) return '请填写代理服务器地址'
  if (/\s/.test(settings.host)) return '代理服务器地址不能包含空白字符'
  if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
    return '代理端口必须是 1–65535 的整数'
  }
  return null
}

/** 规范化绕过列表：逗号/分号/空白分隔 → Chromium 分号分隔规则 */
export function normalizeBypassRules(bypass: string): string {
  return bypass
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(';')
}

export function buildProxyConfig(settings: ProxySettings): ProxyConfigLike {
  const normalized = normalizeProxySettings(settings)
  if (normalized.mode === 'system') return { mode: 'system' }
  if (normalized.mode === 'direct') return { mode: 'direct' }
  const endpoint = `${normalized.host}:${normalized.port}`
  const proxyRules =
    normalized.protocol === 'socks5' ? `socks5://${endpoint}` : `http=${endpoint};https=${endpoint}`
  const proxyBypassRules = normalizeBypassRules(normalized.bypass)
  return proxyBypassRules
    ? { mode: 'fixed_servers', proxyRules, proxyBypassRules }
    : { mode: 'fixed_servers', proxyRules }
}

export function proxySettingsSummary(settings: ProxySettings): string {
  const normalized = normalizeProxySettings(settings)
  if (normalized.mode === 'system') return '当前：跟随系统代理'
  if (normalized.mode === 'direct') return '当前：不使用代理（直连）'
  if (!normalized.host || !normalized.port) return '当前：自定义代理（尚未填写完整）'
  return `当前：${normalized.protocol.toUpperCase()} ${normalized.host}:${normalized.port}`
}
