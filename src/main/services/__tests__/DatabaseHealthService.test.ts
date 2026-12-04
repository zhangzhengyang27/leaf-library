import { beforeEach, describe, expect, it, vi } from 'vitest'

const { pragma, prefGet, prefSet, showError } = vi.hoisted(() => ({
  pragma: vi.fn(),
  prefGet: vi.fn(),
  prefSet: vi.fn(),
  showError: vi.fn()
}))

vi.mock('../../db/database', () => ({ database: { handle: { pragma } } }))
vi.mock('../../db/repos/PrefRepository', () => ({
  prefRepository: { get: prefGet, set: prefSet }
}))
vi.mock('../NotificationService', () => ({
  NotificationService: { getInstance: () => ({ showError }) }
}))
vi.mock('../LogService', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { AUTO_CHECK_INTERVAL_MS, DatabaseHealthService } from '../DatabaseHealthService'

beforeEach(() => {
  pragma.mockReset()
  prefGet.mockReset()
  prefSet.mockReset()
  showError.mockReset()
})

describe('DatabaseHealthService', () => {
  it('从未体检时运行 quick_check 并落 pref', () => {
    prefGet.mockReturnValue(null)
    pragma.mockReturnValue([{ quick_check: 'ok' }])
    const svc = new DatabaseHealthService()
    const r = svc.runIfDue(1000)
    expect(r.ran).toBe(true)
    expect(r.ok).toBe(true)
    expect(pragma).toHaveBeenCalledWith('quick_check')
    expect(prefSet).toHaveBeenCalledWith('db:lastAutoCheckAt', '1000')
    expect(prefSet).toHaveBeenCalledWith('db:lastAutoCheckOk', '1')
  })

  it('未满 30 天不重复跑', () => {
    prefGet.mockImplementation((key: string) => (key === 'db:lastAutoCheckAt' ? String(1000) : '1'))
    const svc = new DatabaseHealthService()
    const r = svc.runIfDue(1000 + AUTO_CHECK_INTERVAL_MS - 1)
    expect(r.ran).toBe(false)
    expect(pragma).not.toHaveBeenCalled()
  })

  it('满 30 天再跑；失败通知且记 0', () => {
    prefGet.mockImplementation((key: string) => (key === 'db:lastAutoCheckAt' ? String(1000) : '1'))
    pragma.mockReturnValue([{ quick_check: 'database disk image is malformed' }])
    const svc = new DatabaseHealthService()
    const r = svc.runIfDue(1000 + AUTO_CHECK_INTERVAL_MS)
    expect(r.ran).toBe(true)
    expect(r.ok).toBe(false)
    expect(prefSet).toHaveBeenCalledWith('db:lastAutoCheckOk', '0')
    expect(showError).toHaveBeenCalled()
  })
})
