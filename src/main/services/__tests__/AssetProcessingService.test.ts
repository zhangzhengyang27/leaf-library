import { describe, expect, it, vi } from 'vitest'
import { AssetProcessingService } from '../AssetProcessingService'
import type { PhotoRepository } from '../../db/repos/PhotoRepository'
import type { ThumbnailService } from '../ThumbnailService'

const { power } = vi.hoisted(() => {
  const listeners: Record<string, () => void> = {}
  return {
    power: {
      listeners,
      isOnBatteryPower: () => true,
      on: (event: string, cb: () => void) => {
        listeners[event] = cb
      }
    }
  }
})

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, powerMonitor: power }))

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

  it('取消排队清掉未开始项并返回数量', () => {
    const s = svc()
    s.pause()
    s.enqueue('a')
    s.enqueue('b')
    expect(s.getQueueStats().pending).toBe(2)
    expect(s.cancelPending()).toBe(2)
    expect(s.getQueueStats().pending).toBe(0)
  })

  it('电池供电降为单并发，接回电源恢复', () => {
    const s = svc()
    s.bindPowerSource()
    expect(s.isPowerConstrained()).toBe(true)
    power.listeners['on-ac']?.()
    expect(s.isPowerConstrained()).toBe(false)
    power.listeners['on-battery']?.()
    expect(s.isPowerConstrained()).toBe(true)
  })

  it('已完成（thumbStatus=1）的素材重复入队直接短路，不重跑解码管线', async () => {
    const notify = vi.fn()
    const getPhotoById = vi.fn(() => ({
      id: 'done-1',
      thumbStatus: 1,
      filePath: '/nonexistent-file.png'
    }))
    const photos = { getPhotoById } as unknown as PhotoRepository
    const s = new AssetProcessingService({
      photos,
      thumbs: {} as ThumbnailService,
      notify
    })
    s.enqueue('done-1')
    await s.onIdle()
    expect(getPhotoById).toHaveBeenCalledWith('done-1')
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ photoId: 'done-1', status: 'done' })
    )
  })
})
