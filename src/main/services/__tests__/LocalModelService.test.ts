import { afterEach, describe, expect, it, vi } from 'vitest'
import { probeLocalModels } from '../LocalModelService'

describe('LocalModelService.probeLocalModels', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('解析 Ollama / LM Studio / llama.cpp 的模型列表', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('11434')) {
          return new Response(JSON.stringify({ models: [{ name: 'qwen2.5vl:7b' }] }), {
            status: 200
          })
        }
        if (url.includes('1234')) {
          return new Response(JSON.stringify({ data: [{ id: 'qwen2-vl-7b' }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ data: [{ id: 'llama-3.2-vision' }] }), {
          status: 200
        })
      })
    )
    const list = await probeLocalModels()
    expect(list.map((p) => p.id)).toEqual(['ollama', 'lmstudio', 'llamacpp'])
    expect(list.every((p) => p.available)).toBe(true)
    expect(list[0].models).toContain('qwen2.5vl:7b')
    expect(list[1].models).toContain('qwen2-vl-7b')
    expect(list[2].endpoint).toBe('http://127.0.0.1:8080/v1')
  })

  it('单个服务不可达不影响其他服务', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('11434')) throw new Error('ECONNREFUSED')
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      })
    )
    const list = await probeLocalModels()
    expect(list[0].available).toBe(false)
    expect(list[0].error).toContain('ECONNREFUSED')
    expect(list[1].available).toBe(true)
  })
})
