import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const { userData } = vi.hoisted(() => ({
  userData: `${process.env.TEMP ?? '/tmp'}/leaf-crash-test-${process.pid}`
}))

vi.mock('electron', () => ({
  app: {
    getPath: (key: string) => (key === 'userData' ? userData : '/home/tester'),
    getVersion: () => '1.2.3',
    isPackaged: false
  }
}))

import { log } from '../LogService'

afterAll(() => rmSync(userData, { recursive: true, force: true }))

beforeEach(() => {
  mkdirSync(userData, { recursive: true })
  for (const f of readdirSync(userData)) {
    if (f === 'crashes') rmSync(join(userData, f), { recursive: true, force: true })
    else rmSync(join(userData, f), { force: true })
  }
})

describe('LogService crash reporting', () => {
  it('默认关闭：captureCrash 不写文件', () => {
    expect(log.getCrashReportingEnabled()).toBe(false)
    expect(log.captureCrash('test', new Error('boom'))).toBeNull()
  })

  it('开启后写脱敏 JSON，并能在列表中看到', () => {
    log.setCrashReportingEnabled(true)
    expect(log.getCrashReportingEnabled()).toBe(true)
    const file = log.captureCrash('uncaughtException', new Error('boom at /home/tester/secret.png'))
    expect(file).toBeTruthy()
    const payload = JSON.parse(readFileSync(file!, 'utf8')) as {
      kind: string
      error: { message: string }
    }
    expect(payload.kind).toBe('leaf-crash')
    expect(payload.error.message).toContain('boom')
    expect(payload.error.message.includes('/home/tester')).toBe(false)
    expect(log.listCrashes().length).toBe(1)
  })

  it('只保留最近 10 份', () => {
    log.setCrashReportingEnabled(true)
    for (let i = 0; i < 12; i++) log.captureCrash('test', new Error(`boom-${i}`))
    expect(log.listCrashes().length).toBe(10)
  })
})
