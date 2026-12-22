/**
 * Leaf × Frond · 统一 AI 服务
 *
 * 不自建第二套 Provider 配置：直接复用 Leaf 既有文本 AI 链
 * （`deepseekConfig.getTextProviderConfig` 的 provider / 端点 / 模型 / safeStorage Key 槽，
 * 以及 `deepseekClient.chat` 的 OpenAI 兼容请求与用量记账）。
 * 启动器 AI 内联页与后续自动化 / Agent 均经由本服务访问模型。
 */
import { chat } from '../../services/deepseekClient'
import { getTextProviderConfig } from '../../services/deepseekConfig'

export interface AiServiceStatus {
  configured: boolean
  provider: string
  label: string
  kind: 'cloud' | 'local'
  model: string
  keyHint: string
}

export interface AiAskResult {
  ok: boolean
  text?: string
  error?: string
  provider: string
  model: string
}

const MAX_PROMPT_LEN = 8000

export function getAiServiceStatus(): AiServiceStatus {
  const cfg = getTextProviderConfig()
  return {
    configured: cfg.keyConfigured,
    provider: cfg.provider,
    label: cfg.label,
    kind: cfg.kind,
    model: cfg.model,
    keyHint: cfg.keyHint
  }
}

export async function askAi(prompt: unknown, system?: unknown): Promise<AiAskResult> {
  const cfg = getTextProviderConfig()
  const text = typeof prompt === 'string' ? prompt.trim().slice(0, MAX_PROMPT_LEN) : ''
  if (!text) {
    return {
      ok: false,
      error: '请输入要发送给 AI 的内容',
      provider: cfg.provider,
      model: cfg.model
    }
  }
  if (!cfg.keyConfigured) {
    return {
      ok: false,
      error: `未配置 ${cfg.label} API Key，请先在 设置 › AI 中配置文本模型`,
      provider: cfg.provider,
      model: cfg.model
    }
  }
  const sys =
    typeof system === 'string' && system.trim()
      ? system.trim().slice(0, 2000)
      : '你是 Leaf 桌面应用内置的效率助手，回答简洁、准确，使用用户的语言。'
  try {
    const res = await chat([
      { role: 'system', content: sys },
      { role: 'user', content: text }
    ])
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'AI 请求失败',
        provider: cfg.provider,
        model: cfg.model
      }
    }
    return {
      ok: true,
      text: (res.text ?? '').trim(),
      provider: cfg.provider,
      model: cfg.model
    }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      provider: cfg.provider,
      model: cfg.model
    }
  }
}
