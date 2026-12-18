import { beforeEach, describe, expect, it, vi } from 'vitest'

const { register, unregister, getSettings, showInfo, startCapture } = vi.hoisted(() => ({
  register: vi.fn(() => true),
  unregister: vi.fn(),
  getSettings: vi.fn(() => ({ shortcutEnabled: true })),
  showInfo: vi.fn(),
  startCapture: vi.fn()
}))

vi.mock('electron', () => ({
  globalShortcut: { register, unregister }
}))

vi.mock('../../services/ScreenshotService', () => ({
  screenshotService: { getSettings, startCapture }
}))

vi.mock('../../services/NotificationService', () => ({
  NotificationService: { getInstance: () => ({ showInfo }) }
}))

import {
  reapplyScreenshotShortcut,
  unregisterScreenshotShortcut
} from '../screenshotShortcuts'

beforeEach(() => {
  unregisterScreenshotShortcut()
  register.mockReset().mockReturnValue(false)
  unregister.mockReset()
  getSettings.mockReset().mockReturnValue({ shortcutEnabled: true })
  showInfo.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('截图全局快捷键注册', () => {
  it('启动时注册失败只记日志，不弹系统通知', () => {
    reapplyScreenshotShortcut()
    reapplyScreenshotShortcut()
    expect(register).toHaveBeenCalledTimes(2)
    expect(showInfo).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('用户主动切换开关时注册失败只提示一次，关闭后重开才会再次提示', () => {
    reapplyScreenshotShortcut({ notifyOnFailure: true })
    reapplyScreenshotShortcut({ notifyOnFailure: true })
    expect(showInfo).toHaveBeenCalledTimes(1)

    getSettings.mockReturnValue({ shortcutEnabled: false })
    reapplyScreenshotShortcut()
    getSettings.mockReturnValue({ shortcutEnabled: true })
    reapplyScreenshotShortcut({ notifyOnFailure: true })
    expect(showInfo).toHaveBeenCalledTimes(2)
  })

  it('注册成功后不会重复注册，关闭开关会注销', () => {
    register.mockReturnValue(true)
    reapplyScreenshotShortcut()
    reapplyScreenshotShortcut()
    expect(register).toHaveBeenCalledTimes(1)

    getSettings.mockReturnValue({ shortcutEnabled: false })
    reapplyScreenshotShortcut()
    expect(unregister).toHaveBeenCalledTimes(1)
  })
})