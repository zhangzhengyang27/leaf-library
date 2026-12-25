import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { app } from 'electron'
import {
  VISION_MAX_BYTES,
  VISION_MAX_EDGE,
  VISION_PROBE_PNG_BASE64,
  getConfig,
  isAllowedVisionEndpoint,
  isVisionConfigured,
  resolveVisionEndpoint,
  setApiKey,
  setVisionConfig,
  suggestVisionMeta,
  testVisionConnection,
  toVisionJpeg,
  type ChatResult
} from '../DeepSeekService'
import {
  chatResponse,
  cleanupVisionImageFixtures,
  createVisionImageFixtures,
  makePhoto,
  SUGGEST_JSON,
  type VisionImageFixtures
} from './deepseekVisionTestKit'

/**
 * M3 看图工作流 · DeepSeekService 视觉链单测（测试夹具与 mock 约定见 deepseekVisionTestKit.ts）。
 *
 * 主进程侧单测，外部依赖全部 mock：
 * - electron：app.getPath 指向一次性目录（deepseek.json 落那里），safeStorage 用可逆桩
 * - photoRepository / tagRepository：内存桩，不碰 SQLite
 * - ThumbnailService：getCachedPath 直接回夹具 jpg（视觉输入只来自缩略图缓存）
 * - fetch：截获请求体，断言 OpenAI 兼容 content 数组形状与图片压缩上限
 */

// ── electron mock：userData 指向一次性目录（把目录挂到 globalThis 供 afterAll 清理）──
vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'leaf-vision-cfg-'))
  ;(globalThis as { __leafVisionCfgDir?: string }).__leafVisionCfgDir = dir
  return {
    app: { getPath: (name: string) => (name === 'userData' ? dir : join(dir, name)) },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`enc:${s}`, 'utf-8'),
      decryptString: (b: Buffer) => {
        const s = b.toString('utf-8')
        if (!s.startsWith('enc:')) throw new Error('密文解不开')
        return s.slice(4)
      }
    }
  }
})

// ── 仓库桩：不碰 SQLite ──
const repos = vi.hoisted(() => ({
  photoRepository: {
    getPhotoById: vi.fn(),
    setDescription: vi.fn(),
    addTagToPhotos: vi.fn(),
    setTags: vi.fn(),
    setAnalysisStage: vi.fn()
  },
  tagRepository: { all: vi.fn(() => []) },
  photoFolderRepository: {
    list: vi.fn((): Array<{ id: string; name: string }> => []),
    assignPhotos: vi.fn(() => 1)
  }
}))
vi.mock('../../db/repos/PhotoRepository', () => ({ photoRepository: repos.photoRepository }))
vi.mock('../../db/repos/PhotoFolderRepository', () => ({
  photoFolderRepository: repos.photoFolderRepository
}))
vi.mock('../../db/repos/PrefRepository', () => {
  const store = new Map<string, string>()
  return {
    prefRepository: {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, value: string) => store.set(key, value)
    }
  }
})

// ── 缩略图桩：视觉输入只来自这里 ──
const thumbs = vi.hoisted(() => ({
  getCachedPath: vi.fn(),
  generate: vi.fn()
}))
vi.mock('../ThumbnailService', () => ({ getThumbnailService: () => thumbs }))

let fixtures: VisionImageFixtures = { dir: '', bigJpgPath: '', smallJpgPath: '' }
let bigJpgPath = ''
let smallJpgPath = ''
let fetchMock: ReturnType<typeof vi.fn>

const cfgDir = (): string => join(app.getPath('userData'), 'deepseek.json')

/** 配齐视觉档：主 Key + 模型名 + 开关（默认不覆盖端点）。返回 false 会让断言立刻翻红 */
function configureVisionSync(endpoint = ''): boolean {
  return (
    setApiKey('sk-vision-test-key-12345678').ok &&
    setVisionConfig({ model: 'deepseek-vl2', endpoint, enabled: true }).ok
  )
}

/** 异步测试里的便捷版本 */
async function configureVision(endpoint = ''): Promise<void> {
  expect(configureVisionSync(endpoint)).toBe(true)
}

beforeAll(async () => {
  fixtures = await createVisionImageFixtures()
  bigJpgPath = fixtures.bigJpgPath
  smallJpgPath = fixtures.smallJpgPath
}, 30000)

afterAll(() => {
  cleanupVisionImageFixtures(fixtures.dir)
  rmSync((globalThis as { __leafVisionCfgDir?: string }).__leafVisionCfgDir ?? '', {
    recursive: true,
    force: true
  })
})

beforeEach(() => {
  rmSync(cfgDir(), { force: true })
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  repos.photoRepository.getPhotoById.mockReset()
  repos.photoRepository.setDescription.mockReset()
  repos.photoRepository.addTagToPhotos.mockReset()
  repos.photoRepository.setTags.mockReset()
  repos.photoRepository.setAnalysisStage.mockReset()
  repos.photoFolderRepository.list.mockReset()
  repos.photoFolderRepository.list.mockReturnValue([])
  repos.photoFolderRepository.assignPhotos.mockReset()
  thumbs.getCachedPath.mockReset()
  thumbs.generate.mockReset()
  thumbs.getCachedPath.mockReturnValue(smallJpgPath)
  thumbs.generate.mockResolvedValue(smallJpgPath)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveVisionEndpoint（端点覆盖归一）', () => {
  it('空覆盖回 DeepSeek 主端点', () => {
    expect(resolveVisionEndpoint('')).toBe('https://api.deepseek.com/chat/completions')
    expect(resolveVisionEndpoint('   ')).toBe('https://api.deepseek.com/chat/completions')
  })

  it('base URL 与完整 URL 都归一到 /chat/completions', () => {
    expect(resolveVisionEndpoint('https://api.siliconflow.cn/v1')).toBe(
      'https://api.siliconflow.cn/v1/chat/completions'
    )
    expect(resolveVisionEndpoint('https://api.siliconflow.cn/v1/')).toBe(
      'https://api.siliconflow.cn/v1/chat/completions'
    )
    expect(resolveVisionEndpoint('https://x.example/v1/chat/completions')).toBe(
      'https://x.example/v1/chat/completions'
    )
  })

  it('E-15：http 只允许本机回环；非 localhost 明文端点请求前拒绝', () => {
    expect(isAllowedVisionEndpoint('http://localhost:11434/v1')).toBe(true)
    expect(isAllowedVisionEndpoint('http://127.0.0.1:1234/v1')).toBe(true)
    expect(isAllowedVisionEndpoint('http://[::1]:8080/v1')).toBe(true)
    expect(isAllowedVisionEndpoint('http://api.example.com/v1')).toBe(false)
    expect(isAllowedVisionEndpoint('http://localhost.evil.com/v1')).toBe(false)
    expect(isAllowedVisionEndpoint('ftp://localhost/v1')).toBe(false)
    expect(resolveVisionEndpoint('http://localhost:11434/v1')).toBe(
      'http://localhost:11434/v1/chat/completions'
    )
    expect(() => resolveVisionEndpoint('http://api.example.com/v1')).toThrow('必须使用 HTTPS')
  })
})

describe('视觉配置存储与入口判定', () => {
  it('默认（未存过配置）模型名落官方 4.1 视觉档，未启用 = 未配置，入口判定 false', () => {
    expect(setApiKey('sk-vision-test-key-12345678').ok).toBe(true)
    const cfg = getConfig()
    expect(cfg.vision.model).toBe('deepseek-4.1')
    expect(cfg.vision.configured).toBe(false)
    expect(isVisionConfigured()).toBe(false)
  })

  it('模型名 + 开关 + 主 Key 三者齐了才算配置好', () => {
    // 缺 Key：即使模型名已填也不算
    expect(setVisionConfig({ model: 'deepseek-vl2', endpoint: '', enabled: true }).ok).toBe(true)
    expect(isVisionConfigured()).toBe(false)
    // 补 Key：齐了
    expect(setApiKey('sk-vision-test-key-12345678').ok).toBe(true)
    expect(isVisionConfigured()).toBe(true)
    // 关开关：入口收回
    expect(setVisionConfig({ model: 'deepseek-vl2', endpoint: '', enabled: false }).ok).toBe(true)
    expect(isVisionConfigured()).toBe(false)
    // 开关回到开，Key 还在
    expect(setVisionConfig({ model: 'deepseek-vl2', endpoint: '', enabled: true }).ok).toBe(true)
    expect(isVisionConfigured()).toBe(true)
  })

  it('校验：enabled 缺模型名拒绝、非 http(s)/非本机明文端点拒绝、保存后 getConfig 回读', () => {
    expect(setApiKey('sk-vision-test-key-12345678').ok).toBe(true)
    expect(setVisionConfig({ model: '', endpoint: '', enabled: true }).ok).toBe(false)
    expect(setVisionConfig({ model: 'm', endpoint: 'ftp://x', enabled: true }).ok).toBe(false)
    expect(
      setVisionConfig({
        model: 'm',
        endpoint: 'http://api.example.com/v1',
        enabled: true
      }).ok
    ).toBe(false)
    expect(
      setVisionConfig({
        model: 'm',
        endpoint: 'http://localhost:11434/v1',
        enabled: true
      }).ok
    ).toBe(true)
    expect(
      setVisionConfig({
        model: 'deepseek-vl2',
        endpoint: 'https://api.siliconflow.cn/v1',
        enabled: true
      }).ok
    ).toBe(true)
    const cfg = getConfig()
    expect(cfg.vision.model).toBe('deepseek-vl2')
    expect(cfg.vision.endpoint).toBe('https://api.siliconflow.cn/v1')
    expect(cfg.vision.enabled).toBe(true)
    expect(cfg.vision.configured).toBe(true)
  })

  it('旧配置里的 http 非本机端点：入口判定直接 false（不会拿 Key 去明文请求）', () => {
    expect(setApiKey('sk-vision-test-key-12345678').ok).toBe(true)
    const raw = JSON.parse(readFileSync(cfgDir(), 'utf-8')) as Record<string, unknown>
    raw.vision = { model: 'deepseek-vl2', endpoint: 'http://api.example.com/v1', enabled: true }
    writeFileSync(cfgDir(), JSON.stringify(raw), { mode: 0o600 })

    expect(getConfig().vision.configured).toBe(false)
    expect(isVisionConfigured()).toBe(false)
    expect(() => resolveVisionEndpoint('http://api.example.com/v1')).toThrow('必须使用 HTTPS')
  })

  it('Key 与视觉档互不覆盖：setApiKey 不清 vision，setVisionConfig 不清 Key', () => {
    expect(setApiKey('sk-vision-test-key-12345678').ok).toBe(true)
    expect(setVisionConfig({ model: 'deepseek-vl2', endpoint: '', enabled: true }).ok).toBe(true)
    expect(getConfig().vision.configured).toBe(true)
    expect(setApiKey('sk-second-key-98765432').ok).toBe(true)
    expect(getConfig().vision.model).toBe('deepseek-vl2')
    expect(getConfig().configured).toBe(true)
  })
})

describe('toVisionJpeg（视觉输入压缩双闸）', () => {
  it('2000×1500 噪声大图压到 ≤768px 且 ≤200KB', async () => {
    const out = await toVisionJpeg(bigJpgPath)
    expect(out.length).toBeLessThanOrEqual(VISION_MAX_BYTES)
    const meta = await sharp(out).metadata()
    expect(meta.format).toBe('jpeg')
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(VISION_MAX_EDGE)
  }, 30000)

  it('小图不放大（withoutEnlargement）', async () => {
    const out = await toVisionJpeg(smallJpgPath)
    const meta = await sharp(out).metadata()
    expect(meta.width).toBe(100)
    expect(meta.height).toBe(80)
  })
})

describe('suggestVisionMeta（看图打标请求）', () => {
  it('未配置视觉模型直接报错，不发请求', async () => {
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    const r = await suggestVisionMeta('img1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('未配置视觉模型')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('非位图（kind≠image）报错不发请求——D-017 教训：不诱导瞎猜', async () => {
    await configureVision()
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'vid1', kind: 'video' }))
    const r = await suggestVisionMeta('vid1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('不是位图')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('素材不存在报错', async () => {
    await configureVision()
    repos.photoRepository.getPhotoById.mockReturnValue(undefined)
    const r = await suggestVisionMeta('ghost')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('素材不存在')
  })

  it('请求体是 OpenAI 兼容 content 数组：text + image_url，图片是 ≤200KB 的 jpeg data URL', async () => {
    await configureVision()
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    fetchMock.mockResolvedValue(
      chatResponse(SUGGEST_JSON, { prompt_tokens: 100, completion_tokens: 10 })
    )
    const r = await suggestVisionMeta('img1')
    expect(r.ok).toBe(true)
    expect(r.description).toBe('一只橘猫趴在窗台')
    expect(r.tags).toEqual(['猫', '橘猫', '窗台'])
    expect(r.tokens).toEqual({ prompt: 100, completion: 10 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(url).toBe('https://api.deepseek.com/chat/completions')
    const body = JSON.parse(init.body) as {
      model: string
      messages: Array<{ role: string; content: unknown }>
    }
    expect(body.model).toBe('deepseek-vl2')
    expect(body.messages[0].role).toBe('system')
    const content = body.messages[1].content as Array<{ type: string; image_url?: { url: string } }>
    expect(Array.isArray(content)).toBe(true)
    expect(content[0].type).toBe('text')
    expect(content[1].type).toBe('image_url')
    const dataUrl = content[1].image_url?.url ?? ''
    expect(dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
    expect(bytes.length).toBeLessThanOrEqual(VISION_MAX_BYTES)
    const imgMeta = await sharp(bytes).metadata()
    expect(Math.max(imgMeta.width ?? 0, imgMeta.height ?? 0)).toBeLessThanOrEqual(VISION_MAX_EDGE)
  }, 30000)

  it('端点覆盖生效：请求打到归一后的覆盖端点', async () => {
    await configureVision('https://api.siliconflow.cn/v1')
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    fetchMock.mockResolvedValue(chatResponse(SUGGEST_JSON))
    await suggestVisionMeta('img1')
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(url).toBe('https://api.siliconflow.cn/v1/chat/completions')
  })

  it('缩略图缓存未命中时按 id 现场生成（路径不经过渲染层）', async () => {
    await configureVision()
    thumbs.getCachedPath.mockReturnValue(null)
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    fetchMock.mockResolvedValue(chatResponse(SUGGEST_JSON))
    await suggestVisionMeta('img1')
    expect(thumbs.generate).toHaveBeenCalledWith('img1', '/tmp/img1.jpg', 1024)
  })

  it('端点返回 401 时错误面带状态码与详情', async () => {
    await configureVision()
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
      text: async () => 'Unauthorized'
    })
    const r = await suggestVisionMeta('img1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('视觉端点返回 401')
    expect(r.error).toContain('Unauthorized')
  })

  it('响应没有内容时报「响应里没有内容」', async () => {
    await configureVision()
    repos.photoRepository.getPhotoById.mockReturnValue(makePhoto({ id: 'img1' }))
    fetchMock.mockResolvedValue(chatResponse(''))
    const r = await suggestVisionMeta('img1')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('响应里没有内容')
  })
})

describe('testVisionConnection（1×1 png 探针）', () => {
  it('未配置直接报错', async () => {
    const r = await testVisionConnection()
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('未配置视觉模型')
  })

  it('发内置 1×1 png（确实是 PNG 魔数 + 1×1），能回文本即算通', async () => {
    await configureVision()
    fetchMock.mockResolvedValue(chatResponse('正常'))
    const r: ChatResult = await testVisionConnection()
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.text).toBe('正常')
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(url).toBe('https://api.deepseek.com/chat/completions')
    const body = JSON.parse(init.body) as {
      messages: Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>
    }
    const dataUrl = body.messages[0].content[1].image_url?.url ?? ''
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    const bytes = Buffer.from(VISION_PROBE_PNG_BASE64, 'base64')
    expect(bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true)
    const meta = await sharp(bytes).metadata()
    expect(meta.format).toBe('png')
    expect(meta.width).toBe(1)
    expect(meta.height).toBe(1)
  })

  it('响应没有内容时同样报「响应里没有内容」口径', async () => {
    await configureVision()
    fetchMock.mockResolvedValue(chatResponse(''))
    const r: ChatResult = await testVisionConnection()
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('响应里没有内容')
  })
})
