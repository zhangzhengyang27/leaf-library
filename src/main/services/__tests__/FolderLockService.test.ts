// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  available: true,
  passwords: new Map<string, string | null>()
}))

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => state.available,
    encryptString: (s: string) => Buffer.from(`enc:${s}`),
    decryptString: (b: Buffer) => {
      const v = b.toString()
      if (!v.startsWith('enc:')) throw new Error('bad cipher')
      return v.slice(4)
    }
  }
}))

vi.mock('../../db/repos', () => ({
  photoFolderRepository: {
    getPassword: (id: string) => state.passwords.get(id) ?? null,
    setPassword: (id: string, v: string | null) => state.passwords.set(id, v)
  }
}))

import {
  folderHasPassword,
  removeFolderPassword,
  setFolderPassword,
  verifyFolderPassword
} from '../FolderLockService'

describe('J-01 FolderLockService', () => {
  beforeEach(() => {
    state.available = true
    state.passwords.clear()
  })

  it('未设密码时验证放行，设密码后需正确口令', () => {
    expect(verifyFolderPassword('f1', 'anything')).toBe(true)
    setFolderPassword('f1', '1234')
    expect(folderHasPassword('f1')).toBe(true)
    expect(verifyFolderPassword('f1', '1234')).toBe(true)
    expect(verifyFolderPassword('f1', '0000')).toBe(false)
  })

  it('改密码必须带旧密码', () => {
    setFolderPassword('f1', 'old')
    expect(() => setFolderPassword('f1', 'new')).toThrow(/旧密码|当前密码/)
    expect(() => setFolderPassword('f1', 'new', 'bad')).toThrow(/当前密码/)
    setFolderPassword('f1', 'new', 'old')
    expect(verifyFolderPassword('f1', 'new')).toBe(true)
  })

  it('删除密码需验证；safeStorage 不可用时拒绝设置', () => {
    setFolderPassword('f1', 'pw')
    expect(removeFolderPassword('f1', 'bad')).toBe(false)
    expect(removeFolderPassword('f1', 'pw')).toBe(true)
    expect(folderHasPassword('f1')).toBe(false)

    state.available = false
    expect(() => setFolderPassword('f2', 'pw')).toThrow(/safeStorage/)
  })
})
