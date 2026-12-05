// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/repos', () => ({
  photoRepository: { getPhotoById: () => null, update: vi.fn() }
}))
vi.mock('../ThumbnailService', () => ({ getThumbnailService: () => ({ invalidate: vi.fn() }) }))
vi.mock('../../stores', () => ({ photoStore: { get: () => undefined } }))
vi.mock('../assetProcessingRef', () => ({ getAssetProcessingRef: () => null }))

import { editableOrThrow, transform, writeBack } from '../ImageEditService'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('J-01 ImageEditService 纯函数', () => {
  it('editableOrThrow 只放行可写回格式', () => {
    expect(() => editableOrThrow('/a/b.JPG')).not.toThrow()
    expect(() => editableOrThrow('/a/b.png')).not.toThrow()
    expect(() => editableOrThrow('/a/b.dng')).toThrow(/不支持/)
    expect(() => editableOrThrow('/a/b')).toThrow(/不支持/)
  })

  it('transform 按 EXIF 摆正后再转 90°，输出尺寸互换', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-edit-'))
    dirs.push(dir)
    const file = join(dir, 'x.png')
    await sharp({ create: { width: 4, height: 2, channels: 3, background: '#fff' } })
      .png()
      .toFile(file)
    const out = await transform(file, (img) => img.rotate(90))
    const meta = await sharp(out).metadata()
    expect(meta.width).toBe(2)
    expect(meta.height).toBe(4)
  })

  it('writeBack 原子替换且不留临时文件', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-edit-'))
    dirs.push(dir)
    const file = join(dir, 'x.png')
    writeFileSync(file, 'old')
    writeBack(file, Buffer.from('new'))
    expect(readFileSync(file, 'utf8')).toBe('new')
    expect(() => readFileSync(`${file}.leaf-edit-tmp`)).toThrow()
  })
})
