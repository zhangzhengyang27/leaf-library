import { beforeEach, describe, expect, it, vi } from 'vitest'

const { prefsStore } = vi.hoisted(() => ({ prefsStore: new Map<string, unknown>() }))

vi.mock('../globalKeys', () => ({
  globalKeyHook: {
    onKeydown: vi.fn(() => vi.fn()),
    onKeyup: vi.fn(() => vi.fn())
  }
}))

vi.mock('../../windows/LauncherWindowManager', () => ({
  toggleLauncher: vi.fn(async () => undefined)
}))

vi.mock('../../services/FrondPreferencesService', () => ({
  frondPreferencesService: {
    getJson: (key: string, fallback: unknown) =>
      prefsStore.has(key) ? prefsStore.get(key) : fallback,
    setJson: (key: string, value: unknown) => {
      prefsStore.set(key, JSON.parse(JSON.stringify(value)))
    }
  }
}))

import {
  decideQuickPress,
  HYPER_KEYCODE_F18,
  hyperKeyService,
  normalizeQuickPress,
  readHyperKeyConfig,
  TAP_THRESHOLD_MS,
  writeHyperKeyConfig
} from '../hyperKey'

describe('Hyper Key 纯逻辑与配置', () => {
  beforeEach(() => prefsStore.clear())

  it('单按判定：窗口期内且未触发命令才为快按', () => {
    expect(decideQuickPress(1000, 1050, false)).toBe(true)
    expect(decideQuickPress(1000, 1000 + TAP_THRESHOLD_MS - 1, false)).toBe(true)
    expect(decideQuickPress(1000, 1000 + TAP_THRESHOLD_MS, false)).toBe(false)
    expect(decideQuickPress(1000, 1050, true)).toBe(false)
    expect(HYPER_KEYCODE_F18).toBe(101)
  })

  it('快按动作非法值回落 toggle，配置读写往返', () => {
    expect(normalizeQuickPress('escape')).toBe('escape')
    expect(normalizeQuickPress('caps')).toBe('caps')
    expect(normalizeQuickPress('nothing')).toBe('nothing')
    expect(normalizeQuickPress('bogus')).toBe('toggle')
    expect(normalizeQuickPress(undefined)).toBe('toggle')

    expect(readHyperKeyConfig()).toEqual({ enabled: false, quickPress: 'toggle' })
    expect(writeHyperKeyConfig({ enabled: true, quickPress: 'caps' })).toEqual({
      enabled: true,
      quickPress: 'caps'
    })
    expect(readHyperKeyConfig()).toEqual({ enabled: true, quickPress: 'caps' })
    expect(writeHyperKeyConfig({ quickPress: 'weird' as never }).quickPress).toBe('toggle')
  })

  it('非 macOS 平台 status.supported=false 且 enable 明确报错', async () => {
    expect(hyperKeyService.getStatus()).toMatchObject({
      supported: process.platform === 'darwin',
      active: false,
      platform: process.platform
    })
    if (process.platform !== 'darwin') {
      await expect(hyperKeyService.enable()).rejects.toThrow('仅支持 macOS')
      hyperKeyService.disposeSync()
    }
  })
})
