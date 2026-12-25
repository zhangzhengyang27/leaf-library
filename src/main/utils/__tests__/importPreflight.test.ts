import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { probeImportFile, probeImportFiles } from '../importPreflight'

describe('B-19 import preflight', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'leaf-preflight-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('可读文件通过，缺失文件逐条失败且保持输入顺序', async () => {
    const a = join(dir, 'a.jpg')
    const b = join(dir, 'b.jpg')
    writeFileSync(a, 'aaa')
    writeFileSync(b, 'bbb')
    const missing = join(dir, 'missing.jpg')
    const r = await probeImportFiles([b, missing, a], { concurrency: 2 })
    expect(r.readable).toEqual([b, a])
    expect(r.failures).toHaveLength(1)
    expect(r.failures[0].path).toBe(missing)
  })

  it('目录不会被当作可导入文件', async () => {
    const r = await probeImportFile(dir)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('不是普通文件')
  })
})
