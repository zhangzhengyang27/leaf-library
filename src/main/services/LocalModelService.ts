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
    probe('lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1', 'http://127.0.0.1:1234/v1/models'),
    probe('llamacpp', 'llama.cpp', 'http://127.0.0.1:8080/v1', 'http://127.0.0.1:8080/v1/models')
  ])
}

export const RECOMMENDED_OLLAMA_MODEL = 'qwen2.5:3b'

export interface PullModelResult {
  ok: boolean
  model: string
  status?: string
  error?: string
}

/**
 * E-04：一键拉取 Ollama 推荐模型。
 *
 * 只允许合法模型名（斜杠/冒号/点/连字符），不接受的输入直接拒绝，避免把任意
 * 字符串拼进 URL。`stream:false` 会等下载完成再返回；超时给 15 分钟（3B 模型在
 * 慢网下也可能超过 10 分钟），期间 UI 显示 loading。
 */
export async function pullOllamaModel(
  model: string = RECOMMENDED_OLLAMA_MODEL
): Promise<PullModelResult> {
  const name = model.trim()
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(name)) {
    return { ok: false, model: name, error: '模型名不合法' }
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15 * 60 * 1000)
  try {
    const res = await fetch('http://127.0.0.1:11434/api/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, stream: false }),
      signal: ctrl.signal
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      return {
        ok: false,
        model: name,
        error: `HTTP ${res.status}${text ? `：${text.slice(0, 200)}` : ''}`
      }
    }
    const body = (await res.json().catch(() => ({}))) as { status?: string }
    return { ok: true, model: name, status: body.status ?? 'success' }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      model: name,
      error: ctrl.signal.aborted ? '拉取超时（15 分钟）' : msg
    }
  } finally {
    clearTimeout(timer)
  }
}
