import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { showMessageBox, openPath } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  openPath: vi.fn()
}))
vi.mock('electron', () => ({
  dialog: { showMessageBox },
  shell: { openPath }
}))

import { backupDirFor } from '../backup'
import { listStartupBackups, openDatabaseWithRecovery } from '../startupRecovery'

const root = mkdtempSync(join(tmpdir(), 'leaf-recovery-test-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const dbPath = join(root, 'lib', 'leaf.db')

beforeEach(() => {
  showMessageBox.mockReset()
  openPath.mockReset()
  openPath.mockResolvedValue('')
  rmSync(join(root, 'lib'), { recursive: true, force: true })
  rmSync(backupDirFor(root, dbPath), { recursive: true, force: true })
})

describe('startupRecovery', () => {
  it('只列本库的 .bak，按新→旧排序', () => {
    mkdirSync(join(root, 'lib'), { recursive: true })
    const dir = backupDirFor(root, dbPath)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'leaf.db.20260101-100000.bak'), 'a')
    writeFileSync(join(dir, 'leaf.db.pre-migration-v30.20260102-100000.bak'), 'b')
    writeFileSync(join(dir, 'other.db.20260103-100000.bak'), 'c')
    expect(listStartupBackups(dbPath, root).map((p) => p.split(/[\\/]/).pop())).toEqual([
      'leaf.db.pre-migration-v30.20260102-100000.bak',
      'leaf.db.20260101-100000.bak'
    ])
  })

  it('用户选“用最近备份恢复”：损坏库改名保留，备份写回后继续启动', async () => {
    mkdirSync(join(root, 'lib'), { recursive: true })
    writeFileSync(dbPath, 'corrupt')
    const dir = backupDirFor(root, dbPath)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'leaf.db.20260101-100000.bak'), 'good')
    showMessageBox.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 0 })

    let opened = false
    const r = await openDatabaseWithRecovery({
      open: () => {
        expect(readFileSync(dbPath, 'utf8')).toBe('good')
        opened = true
      },
      dbPath,
      userDataDir: root,
      error: new Error('file is not a database')
    })

    expect(r.ok).toBe(true)
    expect(opened).toBe(true)
    expect(r.corruptCopy && existsSync(r.corruptCopy)).toBe(true)
    expect(readFileSync(r.corruptCopy!, 'utf8')).toBe('corrupt')
    expect(showMessageBox).toHaveBeenCalledTimes(2)
  })

  it('用户取消恢复时不覆盖库', async () => {
    mkdirSync(join(root, 'lib'), { recursive: true })
    writeFileSync(dbPath, 'corrupt')
    const dir = backupDirFor(root, dbPath)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'leaf.db.20260101-100000.bak'), 'good')
    showMessageBox.mockResolvedValue({ response: 2 })

    const open = vi.fn()
    const r = await openDatabaseWithRecovery({
      open,
      dbPath,
      userDataDir: root,
      error: new Error('bad')
    })
    expect(r.ok).toBe(false)
    expect(open).not.toHaveBeenCalled()
    expect(readFileSync(dbPath, 'utf8')).toBe('corrupt')
  })
})
