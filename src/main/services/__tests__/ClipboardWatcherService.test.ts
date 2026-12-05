import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { on: vi.fn(), getPath: () => '/tmp' },
  clipboard: { readText: vi.fn(async () => ''), read: vi.fn(async () => []) },
  Notification: class {
    static isSupported(): boolean {
      return false
    }
    show(): void {
      /* mock */
    }
  }
}))

import { ClipboardWatcherService } from '../ClipboardWatcherService'

function prefs(initial: Record<string, string> = {}): {
  get: (key: string) => string | null
  set: (key: string, value: string) => void
} {
  const map = new Map(Object.entries(initial))
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value)
    }
  }
}

const photos = { addPhotos: () => [] }

describe('ClipboardWatcherService 暂停状态', () => {
  it('默认未暂停；暂停/继续写入偏好并可读回', () => {
    const p = prefs({ 'clipboard:watch': '1' })
    const svc = new ClipboardWatcherService(p, photos)
    expect(svc.getState()).toEqual({ enabled: true, paused: false })
    svc.setPaused(true)
    expect(svc.getState()).toEqual({ enabled: true, paused: true })
    svc.setPaused(false)
    expect(svc.getState()).toEqual({ enabled: true, paused: false })
  })

  it('关闭监听不影响暂停标记，重新开启后仍按暂停状态工作', () => {
    const p = prefs()
    const svc = new ClipboardWatcherService(p, photos)
    svc.setPaused(true)
    svc.setEnabled(true)
    expect(svc.getState()).toEqual({ enabled: true, paused: true })
    svc.setEnabled(false)
    expect(svc.getState()).toEqual({ enabled: false, paused: true })
  })
})
