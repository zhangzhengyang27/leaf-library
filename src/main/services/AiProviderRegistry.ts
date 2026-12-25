/**
 * E-02：文本任务 provider registry。
 *
 * 这里只放「有哪些 provider、默认端点/模型、是否要 Key」这类静态描述；
 * 用户改过的端点/模型/单价落 prefRepository（见 DeepSeekService），
 * Key 继续走 safeStorage，不进这个文件。
 *
 * 视觉链不在这里：它只有一个 OpenAI 兼容端点 + 模型名，
 * 用 DeepSeek Key 或 localhost 免 Key，语义与文本链不同。
 */
export type AiTextProviderId = 'deepseek' | 'openai' | 'ollama' | 'lmstudio'

export type AiProviderKind = 'cloud' | 'local'

export interface AiProviderDescriptor {
  id: AiTextProviderId
  label: string
  kind: AiProviderKind
  defaultEndpoint: string
  defaultModel: string
  requiresKey: boolean
  /** 默认单价（元/百万 token）；0 = 未内置，交给用户填 */
  defaultInputPerMillion: number
  defaultOutputPerMillion: number
}

export const AI_TEXT_PROVIDERS: readonly AiProviderDescriptor[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'cloud',
    defaultEndpoint: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    defaultInputPerMillion: 0,
    defaultOutputPerMillion: 0
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'cloud',
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    defaultInputPerMillion: 0,
    defaultOutputPerMillion: 0
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    kind: 'local',
    defaultEndpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    defaultModel: 'qwen2.5:3b',
    requiresKey: false,
    defaultInputPerMillion: 0,
    defaultOutputPerMillion: 0
  },
  {
    id: 'lmstudio',
    label: 'LM Studio（本地）',
    kind: 'local',
    defaultEndpoint: 'http://127.0.0.1:1234/v1/chat/completions',
    defaultModel: 'local-model',
    requiresKey: false,
    defaultInputPerMillion: 0,
    defaultOutputPerMillion: 0
  }
] as const

export const DEFAULT_TEXT_PROVIDER: AiTextProviderId = 'deepseek'

export function isAiTextProviderId(value: unknown): value is AiTextProviderId {
  return AI_TEXT_PROVIDERS.some((p) => p.id === value)
}

export function getAiProviderDescriptor(id: AiTextProviderId): AiProviderDescriptor {
  return AI_TEXT_PROVIDERS.find((p) => p.id === id) ?? AI_TEXT_PROVIDERS[0]
}

/** 旧版本 `ai:textProvider=local` 的迁移目标：默认按 Ollama 解释 */
export function normalizeLegacyProvider(value: unknown): AiTextProviderId {
  if (value === 'local') return 'ollama'
  return isAiTextProviderId(value) ? value : DEFAULT_TEXT_PROVIDER
}
