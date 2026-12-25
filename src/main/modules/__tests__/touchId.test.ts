// @vitest-environment node
/**
 * Touch ID 解锁（仅 macOS）：
 * - 用注入 runtime 覆盖 darwin/win32、可/不可用、验证成功/失败/取消；
 * - 真实 PhotosLockService + PrefRepository 内存 mock，钉住「密码锁启用 + 主动开启 + 系统认证成功」三道门槛。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ prefs: new Map<string, string>() }))

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${s}`),
    decryptString: (b: Buffer) => b.toString().replace(/^enc:/, '')
  },
  systemPreferences: {
    canPromptTouchID: () => false,
    promptTouchID: async () => {}
  }
}))

vi.mock('../../db/repos/PrefRepository', () => ({
  prefRepository: {
    get: (key: string) => state.prefs.get(key) ?? null,
    set: (key: string, value: string) => {
      state.prefs.set(key, value)
    },
    delete: (key: string) => {
      state.prefs.delete(key)
    }
  }
}))

import {
  isLibraryLocked,
  lockIsEnabled,
  lockLock,
  lockSetPassword,
  lockSetTouchIdEnabled,
  lockTouchIdEnabled,
  lockUnlockWithTouchId
} from '../../services/PhotosLockService'
import {
  getTouchIdStatus,
  setTouchIdEnabled,
  setTouchIdRuntimeForTest,
  unlockWithTouchId,
  type TouchIdRuntime
} from '../touchId'

function makeRuntime(opts: {
  platform?: string
  canPrompt?: boolean
  prompt?: (reason: string) => Promise<void>
}): TouchIdRuntime {
  return {
    platform: opts.platform ?? 'darwin',
    canPrompt: () => opts.canPrompt ?? true,
    prompt: opts.prompt ?? vi.fn(async () => {}),
    setEnabled: lockSetTouchIdEnabled,
    enabled: lockTouchIdEnabled,
    isLockEnabled: lockIsEnabled,
    unlock: lockUnlockWithTouchId
  }
}

describe('Touch ID 解锁', () => {
  beforeEach(() => {
    state.prefs.clear()
  })
  afterEach(() => {
    setTouchIdRuntimeForTest(null)
  })

  it('非 macOS 降级：status 不支持、开启与解锁均返回 unsupported/仅支持提示', async () => {
    setTouchIdRuntimeForTest(makeRuntime({ platform: 'win32' }))
    expect(getTouchIdStatus()).toMatchObject({
      supported: false,
      available: false,
      enabled: false
    })
    const set = setTouchIdEnabled(true)
    expect(set.ok).toBe(false)
    expect(set.error).toContain('仅支持 macOS')
    const unlock = await unlockWithTouchId()
    expect(unlock).toMatchObject({ ok: false, code: 'unsupported' })
  })

  it('未启用密码锁/未开启 Touch ID 时拒绝解锁，不会误放行会话', async () => {
    setTouchIdRuntimeForTest(makeRuntime({}))
    const noLock = await unlockWithTouchId()
    expect(noLock.code).toBe('not-enabled')
    const enableNoLock = setTouchIdEnabled(true)
    expect(enableNoLock.ok).toBe(false)
    expect(enableNoLock.error).toContain('请先启用密码锁')

    lockSetPassword('pw-1')
    expect(isLibraryLocked()).toBe(true)
    const disabled = await unlockWithTouchId()
    expect(disabled.code).toBe('disabled')
    expect(isLibraryLocked()).toBe(true)
  })

  it('macOS 验证成功：系统 Touch ID 提示后放行会话；取消/失败保持锁定', async () => {
    const promptOk = vi.fn(async () => {})
    setTouchIdRuntimeForTest(makeRuntime({ prompt: promptOk }))
    lockSetPassword('pw-1')
    const set = setTouchIdEnabled(true)
    expect(set).toMatchObject({
      ok: true,
      status: { supported: true, available: true, enabled: true }
    })

    lockLock()
    const okResult = await unlockWithTouchId()
    expect(okResult.ok).toBe(true)
    expect(isLibraryLocked()).toBe(false)
    expect(promptOk).toHaveBeenCalledWith(expect.stringContaining('Leaf'))

    lockLock()
    setTouchIdRuntimeForTest(
      makeRuntime({
        prompt: async () => {
          throw new Error('user cancelled')
        }
      })
    )
    const failed = await unlockWithTouchId()
    expect(failed).toMatchObject({ ok: false, code: 'failed' })
    expect(failed.error).toContain('未通过')
    expect(isLibraryLocked()).toBe(true)
  })

  it('无 Touch ID 硬件/不可用：开启与解锁返回结构化不可用，可关闭开关', async () => {
    setTouchIdRuntimeForTest(makeRuntime({ canPrompt: true }))
    lockSetPassword('pw-1')
    expect(setTouchIdEnabled(true).ok).toBe(true)

    setTouchIdRuntimeForTest(makeRuntime({ canPrompt: false }))
    expect(getTouchIdStatus()).toMatchObject({ supported: true, available: false, enabled: true })
    const unavailable = await unlockWithTouchId()
    expect(unavailable).toMatchObject({ ok: false, code: 'unavailable' })
    expect(unavailable.error).toContain('请使用密码解锁')

    const off = setTouchIdEnabled(false)
    expect(off).toMatchObject({ ok: true, status: { enabled: false } })

    // 关闭后即使可用也不允许生物识别放行
    setTouchIdRuntimeForTest(makeRuntime({ canPrompt: false }))
    setTouchIdRuntimeForTest(makeRuntime({ canPrompt: true }))
    const again = await unlockWithTouchId()
    expect(again.code).toBe('disabled')
  })
})
