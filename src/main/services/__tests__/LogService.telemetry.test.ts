import { beforeEach, describe, expect, it, vi } from 'vitest'

const { state } = vi.hoisted(() => ({
  state: {
    stored: undefined as { value: string } | undefined,
    persisted: [] as Array<[string, string]>
  }
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => `${process.env.TEMP ?? '/tmp'}/leaf-log-telemetry`,
    getVersion: () => '1.2.3',
    isPackaged: false
  }
}))

vi.mock('../../db/database', () => ({
  database: {
    handle: {
      prepare: (sql: string) => ({
        get: () => state.stored,
        run: (...args: unknown[]) => {
          if (sql.includes('INSERT INTO pref_preferences')) {
            state.persisted.push([String(args[0]), String(args[1])])
          }
        }
      })
    }
  }
}))

import { log } from '../LogService'

describe('D-041 遥测仅 off/local', () => {
  beforeEach(() => {
    state.stored = undefined
    state.persisted = []
  })

  it('历史 remote 值启动时被忽略并回落默认 local', () => {
    state.stored = { value: 'remote' }
    expect(log.loadTelemetryMode()).toBe('local')
    expect(log.getMode()).toBe('local')
  })

  it('off / local 正常读取', () => {
    state.stored = { value: 'off' }
    expect(log.loadTelemetryMode()).toBe('off')
    state.stored = { value: 'local' }
    expect(log.loadTelemetryMode()).toBe('local')
  })

  it('setMode 持久化 off / local', () => {
    log.setMode('off')
    expect(log.getMode()).toBe('off')
    log.setMode('local')
    expect(log.getMode()).toBe('local')
    expect(state.persisted).toEqual([
      ['telemetry_mode', 'off'],
      ['telemetry_mode', 'local']
    ])
  })
})
