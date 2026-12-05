import { beforeEach, describe, expect, it, vi } from 'vitest'

const { register, unregister } = vi.hoisted(() => ({
  register: vi.fn(() => true),
  unregister: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => process.cwd(), on: vi.fn() },
  ipcMain: { handle: vi.fn() },
  globalShortcut: { register, unregister },
  BrowserWindow: { getAllWindows: () => [] }
}))

import { applyGlobalShortcuts, unregisterGlobalShortcuts } from '../globalShortcuts'

beforeEach(() => {
  register.mockReset().mockReturnValue(true)
  unregister.mockReset()
  unregisterGlobalShortcuts()
})

describe('G-14 全局快捷键注册', () => {
  it('关闭项不注册，开启项注册并可在重配时撤销', () => {
    const r = applyGlobalShortcuts({
      search: { enabled: true, accelerator: 'CommandOrControl+Shift+K' },
      importFiles: { enabled: false, accelerator: 'CommandOrControl+Shift+I' }
    })
    expect(r.ok).toBe(true)
    expect(register).toHaveBeenCalledTimes(1)
    applyGlobalShortcuts({
      search: { enabled: false, accelerator: '' },
      importFiles: { enabled: false, accelerator: '' }
    })
    expect(unregister).toHaveBeenCalled()
  })

  it('重复组合键与注册失败都给出逐项错误', () => {
    const dup = applyGlobalShortcuts({
      search: { enabled: true, accelerator: 'CommandOrControl+Shift+K' },
      importFiles: { enabled: true, accelerator: 'CommandOrControl+Shift+K' }
    })
    expect(dup.ok).toBe(false)
    expect(dup.errors.importFiles).toContain('重复')

    register.mockReturnValue(false)
    const busy = applyGlobalShortcuts({
      search: { enabled: true, accelerator: 'CommandOrControl+Shift+J' },
      importFiles: { enabled: false, accelerator: '' }
    })
    expect(busy.errors.search).toContain('占用')
  })
})
