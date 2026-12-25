// @vitest-environment node
/**
 * I-01：主进程锁会话。UI 的 locked ref 只是镜像，协议/MCP/ClipServer 必须看
 * `isLibraryLocked()`；这里钉住「启用即锁、验对才解锁、立即锁定、移除即放行」。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const state = vi.hoisted(() => ({
  prefs: new Map<string, string>()
}))

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${s}`),
    decryptString: (b: Buffer) => b.toString().replace(/^enc:/, '')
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
  lockClear,
  lockIsEnabled,
  lockLock,
  lockSetPassword,
  lockSetTouchIdEnabled,
  lockTouchIdEnabled,
  lockUnlockWithTouchId,
  lockVerify
} from '../PhotosLockService'

describe('PhotosLockService · 会话锁状态', () => {
  beforeEach(() => {
    state.prefs.clear()
  })

  it('启用密码后默认锁定；验对解锁；立即锁定再次拒绝；移除密码后放行', () => {
    expect(lockIsEnabled()).toBe(false)
    expect(isLibraryLocked()).toBe(false)

    lockSetPassword('correct horse')
    expect(lockIsEnabled()).toBe(true)
    expect(isLibraryLocked()).toBe(true)

    expect(lockVerify('wrong')).toBe(false)
    expect(isLibraryLocked()).toBe(true)

    expect(lockVerify('correct horse')).toBe(true)
    expect(isLibraryLocked()).toBe(false)

    lockLock()
    expect(isLibraryLocked()).toBe(true)

    expect(lockClear('correct horse')).toBe(true)
    expect(lockIsEnabled()).toBe(false)
    expect(isLibraryLocked()).toBe(false)
  })

  it('改密码需要旧密码；失败不改变已解锁态', () => {
    lockSetPassword('old-pass')
    expect(lockVerify('old-pass')).toBe(true)
    expect(isLibraryLocked()).toBe(false)

    expect(() => lockSetPassword('new-pass', 'wrong')).toThrow('修改密码需先验证当前密码')
    expect(isLibraryLocked()).toBe(false)

    lockSetPassword('new-pass', 'old-pass')
    // 改完立刻回到锁定态
    expect(isLibraryLocked()).toBe(true)
    expect(lockVerify('old-pass')).toBe(false)
    expect(lockVerify('new-pass')).toBe(true)
    expect(isLibraryLocked()).toBe(false)
  })

  it('Touch ID 开关需先有密码锁；改密码/移除密码会清除开关；生物识别放行只改会话态', () => {
    expect(() => lockSetTouchIdEnabled(true)).toThrow('请先启用密码锁')
    lockSetPassword('pw-1')
    expect(isLibraryLocked()).toBe(true)
    lockSetTouchIdEnabled(true)
    expect(lockTouchIdEnabled()).toBe(true)
    expect(lockUnlockWithTouchId()).toBe(true)
    expect(isLibraryLocked()).toBe(false)

    lockLock()
    expect(isLibraryLocked()).toBe(true)
    lockSetPassword('pw-2', 'pw-1')
    expect(lockTouchIdEnabled()).toBe(false)
    lockVerify('pw-2')
    lockSetTouchIdEnabled(true)
    expect(lockTouchIdEnabled()).toBe(true)
    expect(lockClear('pw-2')).toBe(true)
    expect(lockTouchIdEnabled()).toBe(false)
  })
})
