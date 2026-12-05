import { describe, expect, it, vi } from 'vitest'
import { AssetProcessingService } from '../AssetProcessingService'
import type { PhotoRepository } from '../../db/repos/PhotoRepository'
import type { ThumbnailService } from '../ThumbnailService'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))

describe('H-12 后台处理队列暂停', () => {
  function svc(): AssetProcessingService {
    return new AssetProcessingService({
      photos: {} as PhotoRepository,
      thumbs: {} as ThumbnailService,
      notify: vi.fn()
    })
  }

  it('暂停/继续幂等，状态可读', () => {
    const s = svc()
    expect(s.isPaused()).toBe(false)
    s.pause()
    s.pause()
    expect(s.isPaused()).toBe(true)
    expect(s.getQueueStats().paused).toBe(true)
    s.resume()
    s.resume()
    expect(s.isPaused()).toBe(false)
    expect(s.getQueueStats().paused).toBe(false)
  })
})
