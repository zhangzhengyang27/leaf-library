/**
 * E-04：本地模型检测。
 *
 * 只做“有没有、有什么模型”的探测，不替用户改配置；检测到后把 endpoint 填到
 * AI 设置即可（Ollama / LM Studio 都兼容 OpenAI Chat Completions）。
 */
export interface LocalModelProvider {
  id: 'ollama' | 'lmstudio' | 'llamacpp'
  name: string
  endpoint: string
  available: boolean
  models: string[]
  error?: string
}

const TIMEOUT_MS = 1500

async function getJson(url: string): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function modelNames(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return []
  const data = payload as {
    models?: Array<{ name?: string; model?: string }>
    data?: Array<{ id?: string }>
  }
  if (Array.isArray(data.models)) {
    return data.models.map((m) => m.name ?? m.model ?? '').filter(Boolean)
  }
  if (Array.isArray(data.data)) {
    return data.data.map((m) => m.id ?? '').filter(Boolean)
  }
  return []
}

async function probe(
  id: LocalModelProvider['id'],
  name: string,
  endpoint: string,
  url: string
): Promise<LocalModelProvider> {
  try {
    const models = modelNames(await getJson(url))
    return { id, name, endpoint, available: true, models: models.slice(0, 20) }
  } catch (err) {
    return {
      id,
      name,
      endpoint,
      available: false,
      models: [],
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

/** 并行探测三个常见本地服务；任一不可达不抛错，由 UI 显示未启动。 */
export async function probeLocalModels(): Promise<LocalModelProvider[]> {
  return Promise.all([
    probe('ollama', 'Ollama', 'http://127.0.0.1:11434/v1', 'http://127.0.0.1:11434/api/tags'),
    probe(
      'lmstudio',
      'LM Studio',
      'http://127.0.0.1:1234/v1',
      'http://127.0.0.1:1234/v1/models'
    ),
    probe('llamacpp', 'llama.cpp', 'http://127.0.0.1:8080/v1', 'http://127.0.0.1:8080/v1/models')
  ])
}
