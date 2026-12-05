/**
 * F18 ZIP 浏览纯函数单测：路径安全过滤。
 */
import { describe, expect, it, afterAll } from 'vitest'
import { mkdtempSync, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import yazl from 'yazl'
import {
  extractZipEntryDataUrl,
  isEncryptedZipEntry,
  listNestedZipEntries,
  zipEntryPathSafe
} from '../zipBrowse'

const tempDirs: string[] = []

async function makeZip(files: Record<string, Buffer | string>): Promise<Buffer> {
  const zip = new yazl.ZipFile()
  for (const [name, content] of Object.entries(files)) {
    zip.addBuffer(Buffer.isBuffer(content) ? content : Buffer.from(content), name)
  }
  zip.end()
  const chunks: Buffer[] = []
  for await (const chunk of zip.outputStream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

async function writeTempZip(buffer: Buffer): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-zip-'))
  tempDirs.push(dir)
  const file = join(dir, 'outer.zip')
  await fs.writeFile(file, buffer)
  return file
}

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('isEncryptedZipEntry', () => {
  it('bit 0 为 1 视为加密', () => {
    expect(isEncryptedZipEntry(0b0000_0001)).toBe(true)
    expect(isEncryptedZipEntry(0b0000_1001)).toBe(true)
  })

  it('未置位或仅数据描述符位不误判', () => {
    expect(isEncryptedZipEntry(0)).toBe(false)
    expect(isEncryptedZipEntry(0b0000_1000)).toBe(false)
  })
})

describe('zipEntryPathSafe', () => {
  it('正常相对路径通过', () => {
    expect(zipEntryPathSafe('images/a.png')).toBe(true)
    expect(zipEntryPathSafe('a.png')).toBe(true)
    expect(zipEntryPathSafe('deep/dir/file.txt')).toBe(true)
  })

  it('拒绝绝对路径与盘符', () => {
    expect(zipEntryPathSafe('/etc/passwd')).toBe(false)
    expect(zipEntryPathSafe('C:/windows/x.png')).toBe(false)
  })

  it('拒绝 .. 穿越', () => {
    expect(zipEntryPathSafe('../secrets.txt')).toBe(false)
    expect(zipEntryPathSafe('a/../../b.png')).toBe(false)
    expect(zipEntryPathSafe('a/..b/c.png')).toBe(true) // "..b" 是普通目录名
  })

  it('拒绝反斜杠与空名', () => {
    expect(zipEntryPathSafe('a\\b.png')).toBe(false)
    expect(zipEntryPathSafe('')).toBe(false)
  })
})

describe('F-11 嵌套 ZIP', () => {
  it('列出内层 zip 条目并从内层提取文本', async () => {
    const inner = await makeZip({ 'notes/a.txt': '嵌套内容' })
    const outer = await writeTempZip(await makeZip({ 'inner.zip': inner, 'root.txt': 'root' }))

    const entries = await listNestedZipEntries(outer, 'inner.zip')
    expect(entries.map((e) => e.name)).toContain('notes/a.txt')

    const extracted = await extractZipEntryDataUrl(outer, 'notes/a.txt', 'inner.zip')
    expect(extracted?.mime).toBe('text/plain')
    expect(Buffer.from(extracted!.dataUrl.split(',')[1], 'base64').toString()).toBe('嵌套内容')
  })

  it('拒绝非 zip / 穿越路径', async () => {
    const inner = await makeZip({ 'a.txt': 'x' })
    const outer = await writeTempZip(await makeZip({ 'inner.zip': inner }))
    await expect(listNestedZipEntries(outer, '../inner.zip')).rejects.toThrow()
    await expect(listNestedZipEntries(outer, 'inner.txt')).rejects.toThrow()
  })
})
