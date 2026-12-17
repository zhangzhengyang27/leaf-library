// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>
const handlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: { getPath: () => '/home/u/.config/Leaf' },
  ipcMain: {
    handle: (channel: string, fn: Handler) => {
      handlers.set(channel, fn)
    },
    removeHandler: (channel: string) => {
      handlers.delete(channel)
    }
  }
}))
vi.mock('../../services/LogService', () => ({
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }
}))

import { safeHandle } from '../utils'

describe('审查 2026-12-17 · safeHandle 统一 IPC 包装', () => {
  it('异常脱敏后再抛给渲染层：userData 路径替换为 ~/.leaf', async () => {
    safeHandle('demo:boom', () => {
      throw new Error('读取失败: /home/u/.config/Leaf/leaf.db')
    })
    const fn = handlers.get('demo:boom')
    expect(fn).toBeTypeOf('function')
    await expect(fn!({})).rejects.toThrow('~/.leaf/leaf.db')
    await expect(fn!({})).rejects.not.toThrow('/home/u')
  })

  it('形参上限兜底：正常实参透传、同步返回值可用、多余实参拒绝', async () => {
    safeHandle('demo:one', (_event: unknown, a: string) => a.toUpperCase())
    const fn = handlers.get('demo:one')
    await expect(fn!({}, 'x')).resolves.toBe('X')
    await expect(fn!({}, 'x', 'extra')).rejects.toThrow('IPC_INVALID_ARGS')
  })

  it('带默认值形参不误伤：(_e, a, b = "d") 允许 2 个实参', async () => {
    safeHandle('demo:default', (_event: unknown, a: string, b = 'd') => `${a}-${b}`)
    const fn = handlers.get('demo:default')
    await expect(fn!({}, 'a')).resolves.toBe('a-d')
    await expect(fn!({}, 'a', 'b')).resolves.toBe('a-b')
    await expect(fn!({}, 'a', 'b', 'c')).rejects.toThrow('IPC_INVALID_ARGS')
  })
})
