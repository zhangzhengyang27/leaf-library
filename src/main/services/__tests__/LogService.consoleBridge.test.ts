import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, rmSync } from 'node:fs'

const { userData } = vi.hoisted(() => ({
  userData: `${process.env.TEMP ?? '/tmp'}/leaf-log-bridge-${process.pid}`
}))

vi.mock('electron', () => ({
  app: {
    getPath: (key: string) => (key === 'userData' ? userData : '/home/tester'),
    getVersion: () => '1.2.3',
    isPackaged: false
  }
}))

import { log, installConsoleBridge } from '../LogService'

const originalWarn = console.warn
const originalError = console.error

beforeAll(() => {
  mkdirSync(userData, { recursive: true })
  log.setMode('off')
  installConsoleBridge()
})

afterAll(() => {
  console.warn = originalWarn
  console.error = originalError
  rmSync(userData, { recursive: true, force: true })
})

describe('J-09 console bridge', () => {
  it('console.warn / console.error 进入 ring buffer 且带 console scope', () => {
    console.warn('legacy warning', { code: 42 })
    console.error('legacy boom', new Error('kaboom'))

    const preview = log.preview(20)
    expect(
      preview.sample.some((e) => e.scope === 'console' && e.msg.includes('legacy warning'))
    ).toBe(true)
    const boom = preview.sample.find((e) => e.msg.includes('legacy boom'))
    expect(boom?.level).toBe('error')
    expect(boom?.msg).toContain('kaboom')
  })

  it('重复安装不叠加包装', () => {
    installConsoleBridge()
    const before = log.preview(100).total
    console.warn('once only')
    expect(log.preview(100).total).toBe(before + 1)
  })

  it('长消息按 2000 字截断', () => {
    console.warn('x'.repeat(5000))
    const entry = log.preview(5).sample.find((e) => e.msg.startsWith('xxx'))
    expect(entry?.msg.length).toBe(2000)
  })
})
