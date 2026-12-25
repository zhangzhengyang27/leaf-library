// @vitest-environment node
/**
 * K-06：更新通道选择。
 *
 * 只验证偏好读写与 autoUpdater 通道映射；真实拉取 prerelease 需打包产物与网络。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const prefs = vi.hoisted(() => new Map<string, string>())

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  app: { isPackaged: false, getVersion: () => '1.1.0' },
  dialog: { showMessageBox: vi.fn() }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    channel: 'latest',
    allowPrerelease: false,
    on: vi.fn()
  }
}))

vi.mock('../../db/repos/PrefRepository', () => ({
  prefRepository: {
    get: (key: string) => prefs.get(key) ?? null,
    set: (key: string, value: string) => prefs.set(key, value)
  }
}))

import { autoUpdater } from 'electron-updater'
import { getUpdateChannel, setUpdateChannel } from '../AutoUpdateService'

describe('K-06 update channel', () => {
  beforeEach(() => {
    prefs.clear()
    autoUpdater.channel = 'latest'
    autoUpdater.allowPrerelease = false
  })

  it('默认稳定版；切 beta 同时开 prerelease', () => {
    expect(getUpdateChannel()).toBe('stable')
    expect(setUpdateChannel('beta')).toEqual({ ok: true })
    expect(getUpdateChannel()).toBe('beta')
    expect(autoUpdater.channel).toBe('beta')
    expect(autoUpdater.allowPrerelease).toBe(true)
  })

  it('非法通道被拒，不写偏好', () => {
    expect(setUpdateChannel('nightly').ok).toBe(false)
    expect(getUpdateChannel()).toBe('stable')
    expect(prefs.has('update:channel')).toBe(false)
  })
})
