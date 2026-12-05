import { describe, it, expect, vi } from 'vitest'
import { ThumbnailCacheService, type ThumbCachePruneResult } from '../ThumbnailCacheService'
import type { ThumbnailService } from '../ThumbnailService'

function prefs(initial: Record<string, string> = {}): {
  get: (key: string) => string | null
  set: (key: string, value: string) => void
} {
  const map = new Map(Object.entries(initial))
  return {
    get: (key: string) => map.get(key) ?? null,
    set: (key: string, value: string) => {
      map.set(key, value)
    }
  }
}

function fakeThumbs(overrides: Partial<ThumbnailService> = {}): ThumbnailService {
  return {
    prune: vi.fn(async (): Promise<ThumbCachePruneResult> => ({
      removedOrphanDirs: 0,
      removedFiles: 0,
      freedBytes: 0,
      totalBytes: 0
    })),
    has: vi.fn(() => false),
    generate: vi.fn(async (id: string) => `/thumbs/${id}/256.jpg`),
    ...overrides
  } as unknown as ThumbnailService
}

describe('ThumbnailCacheService', () => {
  it('上限默认 2GB，保存时夹在 128MB–10GB', () => {
    const p = prefs()
    const svc = new ThumbnailCacheService(
      p,
      () => fakeThumbs(),
      () => [],
      () => []
    )
    expect(svc.getLimitMb()).toBe(2048)
    expect(svc.setLimitMb(64)).toBe(128)
    expect(svc.setLimitMb(99999)).toBe(10240)
    expect(svc.getLimitMb()).toBe(10240)
  })

  it('自动整理 24 小时内只跑一次，手动可强制跑', async () => {
    let now = Date.now()
    const p = prefs()
    const prune = vi.fn(async () => ({
      removedOrphanDirs: 1,
      removedFiles: 0,
      freedBytes: 10,
      totalBytes: 10
    }))
    const svc = new ThumbnailCacheService(
      p,
      () => fakeThumbs({ prune }),
      () => ['a'],
      () => [],
      () => now
    )
    expect(await svc.run(true)).not.toBeNull()
    expect(prune).toHaveBeenCalledTimes(1)
    now += 60_000
    expect(await svc.run(true)).toBeNull()
    expect(prune).toHaveBeenCalledTimes(1)
    expect(await svc.run(false)).not.toBeNull()
    expect(prune).toHaveBeenCalledTimes(2)
  })

  it('重建缺失缩略图：跳过已有、统计失败，单次不超过 200', async () => {
    const has = vi.fn((id: string) => id === 'has')
    const generate = vi.fn(async (id: string) => {
      if (id === 'bad') throw new Error('decode failed')
      return `/thumbs/${id}/256.jpg`
    })
    const svc = new ThumbnailCacheService(
      prefs(),
      () => fakeThumbs({ has, generate }),
      () => [],
      () => [
        { id: 'has', filePath: '/a.png' },
        { id: 'ok', filePath: '/b.png' },
        { id: 'bad', filePath: '/c.png' }
      ]
    )
    const r = await svc.rebuildMissing(10)
    expect(r).toMatchObject({ scanned: 3, rebuilt: 1, failed: 1, skipped: 1 })
    expect(generate).toHaveBeenCalledTimes(2)
  })
})
