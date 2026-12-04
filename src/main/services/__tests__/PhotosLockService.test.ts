// @vitest-environment node
/**
 * I-01：主进程锁会话。UI 的 locked ref 只是镜像，协议/MCP/ClipServer 必须看
 * `isLibraryLocked()`；这里钉住「启用即锁、验对才解锁、立即锁定、移除即放行」。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const state = vi.hoisted(() => ({
  stored: null as string | null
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
    get: () => state.stored,
    set: (_key: string, value: string) => {
      state.stored = value
    },
    delete: () => {
      state.stored = null
    }
  }
}))

import {
  isLibraryLocked,
  lockClear,
  lockIsEnabled,
  lockLock,
  lockSetPassword,
  lockVerify
} from '../PhotosLockService'

describe('PhotosLockService · 会话锁状态', () => {
  beforeEach(() => {
    state.stored = null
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
})
