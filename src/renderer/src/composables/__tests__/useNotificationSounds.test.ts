import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NOTIFICATION_SOUND_OPTIONS,
  NOTIFICATION_SOUND_PATTERNS,
  notificationSoundEvents,
  notificationSoundMaster,
  playNotificationSound,
  setNotificationSoundEvent,
  setNotificationSoundMaster,
  shouldPlayNotificationSound,
  type NotificationSoundEvent
} from '../useNotificationSounds'

const startedFreqs: number[] = []
const storage = new Map<string, string>()

class FakeAudioContext {
  state = 'running'
  currentTime = 0
  destination = {}
  createGain(): Record<string, unknown> {
    return {
      gain: {
        value: 0,
        setValueAtTime: () => undefined,
        exponentialRampToValueAtTime: () => undefined
      },
      connect: () => undefined
    }
  }
  createOscillator(): Record<string, unknown> {
    return {
      type: 'sine',
      frequency: {
        setValueAtTime: (freq: number) => {
          startedFreqs.push(freq)
        }
      },
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined
    }
  }
  resume(): Promise<void> {
    return Promise.resolve()
  }
}

describe('通知音效配置', () => {
  it('覆盖 4 个事件且每个音型可区分', () => {
    expect(NOTIFICATION_SOUND_OPTIONS).toHaveLength(4)
    const signatures = NOTIFICATION_SOUND_OPTIONS.map((opt) =>
      NOTIFICATION_SOUND_PATTERNS[opt.id].map((tone) => tone.freq).join(',')
    )
    expect(new Set(signatures).size).toBe(4)
    for (const opt of NOTIFICATION_SOUND_OPTIONS) {
      expect(NOTIFICATION_SOUND_PATTERNS[opt.id].length).toBeGreaterThan(0)
    }
  })
})

describe('通知音效开关与播放', () => {
  beforeEach(() => {
    startedFreqs.length = 0
    storage.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v)
    })
    vi.stubGlobal('window', { AudioContext: FakeAudioContext })
    setNotificationSoundMaster(true)
    for (const opt of NOTIFICATION_SOUND_OPTIONS) setNotificationSoundEvent(opt.id, true)
  })

  afterEach(() => {
    setNotificationSoundMaster(true)
    for (const opt of NOTIFICATION_SOUND_OPTIONS) setNotificationSoundEvent(opt.id, true)
    vi.unstubAllGlobals()
  })

  it('总开关关闭时任何事件都不播放', () => {
    setNotificationSoundMaster(false)
    expect(notificationSoundMaster.value).toBe(false)
    expect(storage.get('leaf.notify.sound.master')).toBe('0')
    expect(shouldPlayNotificationSound('screenshot')).toBe(false)
    playNotificationSound('screenshot')
    expect(startedFreqs).toHaveLength(0)
  })

  it('单个事件关闭只影响该事件并持久化', () => {
    setNotificationSoundEvent('delete-folder', false)
    expect(storage.get('leaf.notify.sound.delete-folder')).toBe('0')
    expect(shouldPlayNotificationSound('delete-folder')).toBe(false)
    expect(shouldPlayNotificationSound('delete-items')).toBe(true)
    expect(notificationSoundEvents['delete-folder']).toBe(false)
  })

  it('开启时按音型合成对应数量的音符', () => {
    playNotificationSound('screenshot')
    expect(startedFreqs).toEqual(NOTIFICATION_SOUND_PATTERNS.screenshot.map((tone) => tone.freq))
  })

  it('没有 Web Audio 环境时静默跳过不抛错', () => {
    vi.stubGlobal('window', {})
    // 清掉模块内已缓存的 AudioContext：直接校验门控逻辑与不抛错
    expect(() => playNotificationSound('extension-collect' as NotificationSoundEvent)).not.toThrow()
  })
})
