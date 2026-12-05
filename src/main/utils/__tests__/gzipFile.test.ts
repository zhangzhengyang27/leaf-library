import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipFile, gunzipFile } from '../gzipFile'

describe('H-09 备份 gzip', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('压缩后解压与原文一致', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-gzip-'))
    dirs.push(dir)
    const src = join(dir, 'a.db')
    const gz = join(dir, 'a.db.gz')
    const out = join(dir, 'b.db')
    const text = 'leaf backup '.repeat(1000)
    writeFileSync(src, text)
    await gzipFile(src, gz)
    expect(readFileSync(gz).length).toBeLessThan(Buffer.byteLength(text))
    await gunzipFile(gz, out)
    expect(readFileSync(out, 'utf8')).toBe(text)
  })
})
