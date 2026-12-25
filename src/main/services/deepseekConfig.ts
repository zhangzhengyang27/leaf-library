/**
 * Leaf · DeepSeek/AI 文本 provider 配置、Key 存取与端点校验。
 * 从 DeepSeekService.ts 拆出，保持原有对外导出由 DeepSeekService re-export。
 */
import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { prefRepository } from '../db/repos/PrefRepository'
import {
  AI_TEXT_PROVIDERS,
  DEFAULT_TEXT_PROVIDER,
  getAiProviderDescriptor,
  normalizeLegacyProvider,
  type AiTextProviderId
} from './AiProviderRegistry'

export const DEEPSEEK_DESCRIPTOR = getAiProviderDescriptor('deepseek')
export const ENDPOINT = DEEPSEEK_DESCRIPTOR.defaultEndpoint
export const LOCAL_TEXT_DEFAULT_ENDPOINT = getAiProviderDescriptor('ollama').defaultEndpoint
const PREF_TEXT_PROVIDER = 'ai:textProvider'
const PREF_LOCAL_ENDPOINT = 'ai:localTextEndpoint'
const PREF_LOCAL_MODEL = 'ai:localTextModel'
const PREF_TEXT_FALLBACK = 'ai:textFallback'
const PREF_PROVIDER_PREFIX = 'ai:provider:'
/**
 * 视觉档默认模型：DeepSeek 4.1 起官方支持视觉（2026-09-27 用户确认；公开检索口径滞后，
 * 以控制台模型列表为准）。端点默认就是官方主端点，配合既有 Key 开箱即用；
 * 用托管平台（如 SiliconFlow 跑开源 VL 权重）时在设置页改模型名/端点即可。
 */
export const VISION_DEFAULT_MODEL = 'deepseek-4.1'

export function cfgPath(): string {
  return join(app.getPath('userData'), 'deepseek.json')
}

export function readRawCfg(): StoredCfg {
  try {
    return JSON.parse(readFileSync(cfgPath(), 'utf-8')) as StoredCfg
  } catch {
    return {}
  }
}

export function decryptSlot(enc: string | undefined): string | null {
  if (!enc || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    // 换机/换系统后钥匙环变了：密文解不开就是没有 Key，别把密文当明文用
    return null
  }
}

/**
 * E-02：Key 按 provider 分槽。旧文件只有 `key`（DeepSeek），继续兼容；
 * 新写入同时维护 `keys[provider]`，DeepSeek 额外保留顶层 `key` 供旧版本回读。
 */
export function readStoredKey(provider: AiTextProviderId = 'deepseek'): string | null {
  const raw = readRawCfg()
  const slot = raw.keys?.[provider] ?? (provider === 'deepseek' ? raw.key : undefined)
  return decryptSlot(slot)
}

export function writeStoredKey(
  key: string | null,
  provider: AiTextProviderId = 'deepseek'
): { ok: true } | { ok: false; error: string } {
  const path = cfgPath()
  const raw = readRawCfg()
  const keys = { ...(raw.keys ?? {}) }
  if (key === null) {
    delete keys[provider]
    if (provider === 'deepseek') delete raw.key
  } else {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: '本机系统密钥环不可用，无法安全保存 API Key' }
    }
    try {
      const enc = safeStorage.encryptString(key).toString('base64')
      keys[provider] = enc
      if (provider === 'deepseek') raw.key = enc
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }
  try {
    raw.keys = keys
    writeFileSync(path, JSON.stringify(raw), { mode: 0o600 })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

// —— 视觉打标配置（M3）——
/**
 * deepseek.json 里除了 Key 还挂视觉档配置：
 *   { key: "<safeStorage 密文>", vision: { model, endpoint, enabled } }
 *
 * Key 是凭据，必须 safeStorage 加密；模型名与端点是**配置不是凭据**，
 * 明文存在同一个 0600 文件里即可（safeStorage 不可用的 Linux 上视觉档照样能配，
 * 只有 Key 保存会被挡——与文本链同一条限制）。
 */
export interface VisionConfig {
  /** 视觉模型名（如 deepseek-vl2）；空 = 未配置视觉，相关入口一律不出现 */
  model: string
  /** OpenAI 兼容端点覆盖；空 = 用 DeepSeek 主端点（官方视觉档上线后不用改代码） */
  endpoint: string
  /** 用户开关：关了就算 model 还在也不出入口 */
  enabled: boolean
}

interface StoredCfg {
  key?: string
  keys?: Record<string, string>
  vision?: Partial<VisionConfig>
}

export function readVisionRaw(): { vision?: Partial<VisionConfig> } {
  try {
    const raw = JSON.parse(readFileSync(cfgPath(), 'utf-8')) as StoredCfg
    return raw.vision ? { vision: raw.vision } : {}
  } catch {
    return {}
  }
}

export function readVisionConfig(): VisionConfig {
  const v = readVisionRaw().vision ?? {}
  return {
    // 未存过时默认官方 4.1 视觉档；显式存了空串仍视为「留空 = 未配置」（设置页语义不变）
    model: typeof v.model === 'string' ? v.model : VISION_DEFAULT_MODEL,
    endpoint: typeof v.endpoint === 'string' ? v.endpoint : '',
    enabled: v.enabled === true
  }
}

/** 视觉链入口判定：模型名 + 开关 +（主 Key 或本地端点）齐了才算配置好 */
export function isVisionConfigured(): boolean {
  const v = readVisionConfig()
  const local = v.endpoint.trim() !== '' && isLocalHttpEndpoint(v.endpoint)
  return (
    v.enabled &&
    !!v.model.trim() &&
    (readStoredKey() !== null || local) &&
    isAllowedVisionEndpoint(v.endpoint)
  )
}

export function writeVisionConfig(cfg: VisionConfig): { ok: true } | { ok: false; error: string } {
  try {
    const raw = JSON.parse(
      existsSync(cfgPath()) ? readFileSync(cfgPath(), 'utf-8') : '{}'
    ) as StoredCfg
    raw.vision = cfg
    writeFileSync(cfgPath(), JSON.stringify(raw), { mode: 0o600 })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

/**
 * E-15：非本机端点必须 HTTPS，防 API Key 与缩略图明文走公网。
 * 仅放行 localhost / 127.0.0.1 / [::1] 的 http（本机 Ollama、LM Studio 等）。
 */
export function isAllowedVisionEndpoint(endpoint: string): boolean {
  const raw = endpoint.trim()
  if (!raw) return true
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    const host = url.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

/** 端点覆盖归一：接受 base（…/v1）或完整 URL，统一补到 /chat/completions */
export function resolveVisionEndpoint(endpointOverride: string): string {
  const base = endpointOverride.trim().replace(/\/+$/, '')
  if (!base) return ENDPOINT
  if (!isAllowedVisionEndpoint(base)) {
    throw new Error('AI 端点不安全：非 localhost 必须使用 HTTPS')
  }
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`
}

/** 设置页写入视觉档；enabled 不打开时不要求模型名已填（半配置是合法中间态）。字段做未知类型收窄 */
export function setVisionConfig(input: {
  model?: unknown
  endpoint?: unknown
  enabled?: unknown
}): { ok: true } | { ok: false; error: string } {
  const model = (typeof input.model === 'string' ? input.model : '').trim().slice(0, 120)
  const endpoint = (typeof input.endpoint === 'string' ? input.endpoint : '').trim().slice(0, 300)
  const enabled = input.enabled === true
  if (endpoint && !isAllowedVisionEndpoint(endpoint)) {
    return { ok: false, error: '非 localhost 的 AI 端点必须使用 HTTPS' }
  }
  if (enabled && !model) {
    return { ok: false, error: '要先填视觉模型名才能开启' }
  }
  return writeVisionConfig({ model, endpoint, enabled })
}

export function isConfigured(): boolean {
  return getTextProviderConfig().keyConfigured
}

/** 本地文本端点只允许 localhost，避免把“本地”配成远程绕过 Key 检查 */
export function isLocalHttpEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

export function localChatEndpoint(endpoint: string): string {
  const base = endpoint.trim().replace(/\/+$/, '')
  if (!base) return LOCAL_TEXT_DEFAULT_ENDPOINT
  if (!isLocalHttpEndpoint(base)) throw new Error('本地文本端点必须是 localhost 或 HTTPS')
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`
}

export interface TextProviderConfig {
  provider: AiTextProviderId
  label: string
  kind: 'cloud' | 'local'
  endpoint: string
  model: string
  requiresKey: boolean
  keyConfigured: boolean
  keyHint: string
  pricing: { inputPerMillion: number; outputPerMillion: number }
  /** 本地/第三方失败时是否允许回退 DeepSeek（会产生远程费用，默认关） */
  fallback: boolean
  /** E-04 兼容字段：等价于 endpoint / model */
  localEndpoint: string
  localModel: string
}

export interface TextProviderRegistryItem extends TextProviderConfig {
  defaultEndpoint: string
  defaultModel: string
}

export function providerPref(
  id: AiTextProviderId,
  field: 'endpoint' | 'model' | 'priceInput' | 'priceOutput'
): string | null {
  try {
    return prefRepository.get(`${PREF_PROVIDER_PREFIX}${id}:${field}`)
  } catch {
    return null
  }
}

export function readProviderSettings(id: AiTextProviderId): {
  endpoint: string
  model: string
  inputPerMillion: number
  outputPerMillion: number
} {
  const d = getAiProviderDescriptor(id)
  let endpoint = providerPref(id, 'endpoint') ?? ''
  let model = providerPref(id, 'model') ?? ''
  // 旧版只有 ai:localText*（当时 local 就是 Ollama）；只在 Ollama 槽位兼容读取
  if (id === 'ollama') {
    if (!endpoint) {
      try {
        endpoint = prefRepository.get(PREF_LOCAL_ENDPOINT) ?? ''
      } catch {
        endpoint = ''
      }
    }
    if (!model) {
      try {
        model = prefRepository.get(PREF_LOCAL_MODEL) ?? ''
      } catch {
        model = ''
      }
    }
  }
  const input = Number(providerPref(id, 'priceInput') ?? d.defaultInputPerMillion)
  const output = Number(providerPref(id, 'priceOutput') ?? d.defaultOutputPerMillion)
  return {
    endpoint: endpoint || d.defaultEndpoint,
    model: model || d.defaultModel,
    inputPerMillion: Number.isFinite(input) && input >= 0 ? input : d.defaultInputPerMillion,
    outputPerMillion: Number.isFinite(output) && output >= 0 ? output : d.defaultOutputPerMillion
  }
}

export function getTextProviderConfig(): TextProviderConfig {
  let provider: AiTextProviderId = DEFAULT_TEXT_PROVIDER
  let fallback = false
  try {
    provider = normalizeLegacyProvider(prefRepository.get(PREF_TEXT_PROVIDER))
    fallback = prefRepository.get(PREF_TEXT_FALLBACK) === '1'
  } catch {
    /* prefs 不可用时用默认 */
  }
  const d = getAiProviderDescriptor(provider)
  const settings = readProviderSettings(provider)
  const key = d.requiresKey ? readStoredKey(provider) : null
  return {
    provider,
    label: d.label,
    kind: d.kind,
    endpoint: settings.endpoint,
    model: settings.model,
    requiresKey: d.requiresKey,
    keyConfigured: !d.requiresKey || key !== null,
    keyHint: key ? `…${key.slice(-4)}` : '',
    pricing: {
      inputPerMillion: settings.inputPerMillion,
      outputPerMillion: settings.outputPerMillion
    },
    fallback,
    localEndpoint: settings.endpoint,
    localModel: settings.model
  }
}

/** E-02：设置页的 provider 列表（含各自端点/模型/Key 状态，永不回传 Key 本体） */
export function getTextProviderRegistry(): TextProviderRegistryItem[] {
  return AI_TEXT_PROVIDERS.map((d) => {
    const settings = readProviderSettings(d.id)
    const key = d.requiresKey ? readStoredKey(d.id) : null
    return {
      provider: d.id,
      label: d.label,
      kind: d.kind,
      endpoint: settings.endpoint,
      model: settings.model,
      requiresKey: d.requiresKey,
      keyConfigured: !d.requiresKey || key !== null,
      keyHint: key ? `…${key.slice(-4)}` : '',
      pricing: {
        inputPerMillion: settings.inputPerMillion,
        outputPerMillion: settings.outputPerMillion
      },
      fallback: getTextProviderConfig().fallback,
      localEndpoint: settings.endpoint,
      localModel: settings.model,
      defaultEndpoint: d.defaultEndpoint,
      defaultModel: d.defaultModel
    }
  })
}

/** E-02/E-04：文本任务切 provider（DeepSeek/OpenAI/Ollama/LM Studio），保存端点、模型、单价 */
export function setTextProviderConfig(input: {
  provider?: unknown
  endpoint?: unknown
  localEndpoint?: unknown
  model?: unknown
  localModel?: unknown
  fallback?: unknown
  priceInput?: unknown
  priceOutput?: unknown
}): { ok: true } | { ok: false; error: string } {
  const current = getTextProviderConfig()
  const provider = normalizeLegacyProvider(input.provider ?? current.provider)
  const d = getAiProviderDescriptor(provider)
  const rawEndpoint = typeof input.endpoint === 'string' ? input.endpoint : input.localEndpoint
  const rawModel = typeof input.model === 'string' ? input.model : input.localModel
  const endpoint = (typeof rawEndpoint === 'string' ? rawEndpoint : '').trim().slice(0, 300)
  const model = (typeof rawModel === 'string' ? rawModel : '').trim().slice(0, 120)
  const fallback = input.fallback === undefined ? current.fallback : input.fallback === true
  if (endpoint && !isLocalHttpEndpoint(endpoint)) {
    return { ok: false, error: '文本端点必须是 localhost 或 HTTPS' }
  }
  if (!model && (provider === 'ollama' || provider === 'lmstudio')) {
    return { ok: false, error: '本地模型名不能为空' }
  }
  const priceInput = Number(input.priceInput)
  const priceOutput = Number(input.priceOutput)
  const prev = readProviderSettings(provider)
  try {
    prefRepository.set(PREF_TEXT_PROVIDER, provider)
    prefRepository.set(`${PREF_PROVIDER_PREFIX}${provider}:endpoint`, endpoint || d.defaultEndpoint)
    prefRepository.set(`${PREF_PROVIDER_PREFIX}${provider}:model`, model || d.defaultModel)
    prefRepository.set(
      `${PREF_PROVIDER_PREFIX}${provider}:priceInput`,
      String(Number.isFinite(priceInput) && priceInput >= 0 ? priceInput : prev.inputPerMillion)
    )
    prefRepository.set(
      `${PREF_PROVIDER_PREFIX}${provider}:priceOutput`,
      String(Number.isFinite(priceOutput) && priceOutput >= 0 ? priceOutput : prev.outputPerMillion)
    )
    prefRepository.set(PREF_TEXT_FALLBACK, fallback ? '1' : '0')
    // 旧版本地槽位继续同步，回退旧版本/旧设置页时仍能读到
    if (d.kind === 'local') {
      prefRepository.set(PREF_LOCAL_ENDPOINT, endpoint || d.defaultEndpoint)
      prefRepository.set(PREF_LOCAL_MODEL, model || d.defaultModel)
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

/** 设置页展示用：永不回传 Key 本体 */
const AUTO_VISION_KEY = 'ai:autoVisionOnImport'

/** E-09：入库自动视觉打标（按库 opt-in；默认关，避免无感产生 API 费用） */
export function getAutoVisionOnImport(): boolean {
  try {
    return prefRepository.get(AUTO_VISION_KEY) === '1'
  } catch {
    return false
  }
}

export function setAutoVisionOnImport(enabled: boolean): { ok: true } {
  prefRepository.set(AUTO_VISION_KEY, enabled ? '1' : '0')
  return { ok: true }
}

export function getConfig(): {
  configured: boolean
  deepseekKeyConfigured: boolean
  model: string
  hint: string
  text: TextProviderConfig
  textProviders: TextProviderRegistryItem[]
  vision: VisionConfig & { configured: boolean }
  autoVisionOnImport: boolean
} {
  const text = getTextProviderConfig()
  const vision = readVisionConfig()
  return {
    configured: text.keyConfigured,
    deepseekKeyConfigured: readStoredKey('deepseek') !== null,
    model: text.model,
    hint: text.keyHint,
    text,
    textProviders: getTextProviderRegistry(),
    vision: { ...vision, configured: isVisionConfigured() },
    autoVisionOnImport: getAutoVisionOnImport()
  }
}

export function setApiKey(
  key: string,
  providerId: unknown = 'deepseek'
): { ok: true } | { ok: false; error: string } {
  const provider = normalizeLegacyProvider(providerId)
  const d = getAiProviderDescriptor(provider)
  if (!d.requiresKey) return { ok: false, error: `${d.label} 不需要 API Key` }
  const trimmed = key.trim()
  if (!trimmed) return { ok: false, error: 'API Key 为空' }
  if (!/^[A-Za-z0-9._-]{8,}$/.test(trimmed)) {
    return { ok: false, error: 'API Key 格式看起来不对（至少 8 位，只含字母/数字/._-）' }
  }
  return writeStoredKey(trimmed, provider)
}

export function clearApiKey(
  providerId: unknown = 'deepseek'
): { ok: true } | { ok: false; error: string } {
  return writeStoredKey(null, normalizeLegacyProvider(providerId))
}
