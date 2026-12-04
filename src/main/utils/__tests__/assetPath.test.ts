import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/repos/PhotoRepository', () => ({
  photoRepository: { getPhotoByPathIncludingDeleted: vi.fn() }
}))

import { photoRepository } from '../../db/repos/PhotoRepository'
import { decodeProtocolPath, resolveAssetPath } from '../assetPath'

const lookup = vi.mocked(photoRepository.getPhotoByPathIncludingDeleted)
const dir = mkdtempSync(join(tmpdir(), 'leaf-asset-path-'))
const owned = join(dir, 'owned.png')

beforeEach(() => {
  lookup.mockReset()
  writeFileSync(owned, 'x')
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('I-06 协议路径 fuzz', () => {
  it('100 个穿越/UNC/编码/长路径样本全部拒绝', () => {
    lookup.mockReturnValue(undefined)
    const attacks = [
      '../../etc/passwd',
      '..\\..\\Windows\\win.ini',
      '%2e%2e%2f%2e%2e%2fetc%2fpasswd',
      '..%252f..%252fetc%252fpasswd',
      'file:///etc/passwd',
      '\\\\server\\share\\secret.png',
      '//server/share/secret.png',
      'C:\\Windows\\System32\\config\\SAM',
      '/'.repeat(4096),
      'a'.repeat(5000),
      'thumb://../../etc/passwd',
      'rawfile:///%00/etc/passwd',
      '..././..././secret',
      '..%5c..%5cwindows%5cwin.ini'
    ]
    for (let i = 0; i < 86; i++) attacks.push(`../../secret-${i}.png`)
    expect(attacks).toHaveLength(100)
    for (const raw of attacks) {
      expect(() => resolveAssetPath(decodeProtocolPath(raw))).not.toThrow()
      expect(resolveAssetPath(decodeProtocolPath(raw))).toBeNull()
    }
  })

  it('已入库且文件存在才放行；文件被删除后同样拒绝', () => {
    lookup.mockReturnValue({ filePath: owned } as never)
    expect(resolveAssetPath(owned)).toBe(owned)
    rmSync(owned, { force: true })
    expect(resolveAssetPath(owned)).toBeNull()
  })

  it('非法百分号编码不抛错，按原样交给归属校验', () => {
    lookup.mockReturnValue(undefined)
    expect(() => decodeProtocolPath('%E0%A4%A')).not.toThrow()
    expect(resolveAssetPath(decodeProtocolPath('%E0%A4%A'))).toBeNull()
  })
})
