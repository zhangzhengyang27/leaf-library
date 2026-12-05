import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const { userData } = vi.hoisted(() => ({
  userData: `${process.env.TEMP ?? '/tmp'}/leaf-log-preview-${process.pid}`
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

describe('I-13 log preview / export filter', () => {
  it('preview 给出计数与最近脱敏样本', () => {
    mkdirSync(userData, { recursive: true })
    log.setMode('off')
    log.info('preview-test', 'open /home/tester/private/a.png?token=abc')
    log.warn('preview-test', 'warn')
    log.error('preview-test', 'boom')

    const preview = log.preview(3)
    expect(preview.total).toBeGreaterThanOrEqual(3)
    expect(preview.error).toBeGreaterThanOrEqual(1)
    expect(preview.sample).toHaveLength(3)
    expect(preview.sample[0].msg).toBe('boom')
    expect(preview.sample.some((e) => e.msg.includes('/home/tester'))).toBe(false)
  })

  it('onlyErrors 只导出 error 级条目', async () => {
    mkdirSync(join(userData, 'logs'), { recursive: true })
    const file = await log.export({ onlyErrors: true })
    const payload = JSON.parse(readFileSync(join(file), 'utf8')) as {
      entries: Array<{ level: string; scope: string }>
    }
    expect(payload.entries.length).toBeGreaterThanOrEqual(1)
    expect(payload.entries.every((e) => e.level === 'error')).toBe(true)
    expect(payload.entries.some((e) => e.scope === 'preview-test')).toBe(true)
  })
})
