import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  buildXmpSidecar,
  parseXmpSidecar,
  readXmpSidecar,
  writeXmpSidecar,
  xmpSidecarPath
} from '../xmpSidecar'

const temps: string[] = []

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('xmpSidecar', () => {
  it('写出评分/关键词/描述与拍摄时间，并转义 XML 特殊字符', () => {
    const xml = buildXmpSidecar({
      fileName: 'a & b.jpg',
      rating: 5,
      tags: ['leaf', 'a<b'],
      description: 'quote " and apostrophe \'',
      takenAt: Date.UTC(2026, 0, 2, 3, 4, 5)
    })

    expect(xml).toContain('<xmp:Rating>5</xmp:Rating>')
    expect(xml).toContain('a &amp; b')
    expect(xml).toContain('a&lt;b')
    expect(xml).toContain('quote &quot; and apostrophe &apos;')
    expect(xml).toContain('<photoshop:DateCreated>2026-01-02T03:04:05.000Z</photoshop:DateCreated>')
    expect(xml).toContain('<rdf:li>leaf</rdf:li>')
  })

  it('评分钳制到 0–5；无标签/描述时省略对应块', () => {
    const high = buildXmpSidecar({ fileName: 'x.png', rating: 99 })
    expect(high).toContain('<xmp:Rating>5</xmp:Rating>')
    expect(high).not.toContain('<dc:subject>')
    expect(high).not.toContain('<dc:description>')

    const low = buildXmpSidecar({ fileName: 'x.png', rating: -3 })
    expect(low).toContain('<xmp:Rating>0</xmp:Rating>')
  })

  it('sidecar 路径替换最后一个扩展名，无扩展名时追加', () => {
    expect(xmpSidecarPath('/tmp/a.jpg')).toBe('/tmp/a.xmp')
    expect(xmpSidecarPath('/tmp/a.tar.gz')).toBe('/tmp/a.tar.xmp')
    expect(xmpSidecarPath('/tmp/noext')).toBe('/tmp/noext.xmp')
  })

  it('writeXmpSidecar 与导出图同目录写 UTF-8 文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-xmp-'))
    temps.push(dir)
    const out = join(dir, 'photo.webp')
    const sidecar = writeXmpSidecar(out, { fileName: '图片.jpg', rating: 3, tags: ['中文'] })

    expect(sidecar).toBe(join(dir, 'photo.xmp'))
    const text = readFileSync(sidecar, 'utf-8')
    expect(text).toContain('<rdf:li>中文</rdf:li>')
    expect(text).toContain('<xmp:Rating>3</xmp:Rating>')
  })

  it('parseXmpSidecar 回读评分/描述/关键词并反转义', () => {
    const xml = buildXmpSidecar({
      fileName: 'a.jpg',
      rating: 4,
      tags: ['leaf', 'a<b'],
      description: 'quote " and apostrophe \'',
      takenAt: Date.UTC(2026, 0, 2, 3, 4, 5)
    })
    const data = parseXmpSidecar(xml)
    expect(data.rating).toBe(4)
    expect(data.tags).toEqual(['leaf', 'a<b'])
    expect(data.description).toBe('quote " and apostrophe \'')
    expect(data.takenAt).toBe(Date.UTC(2026, 0, 2, 3, 4, 5))
  })

  it('readXmpSidecar：缺失返回 null，坏 XML 不抛错', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-xmp-'))
    temps.push(dir)
    const media = join(dir, 'photo.jpg')
    expect(readXmpSidecar(media)).toBeNull()

    writeFileSync(join(dir, 'photo.xmp'), '<x:xmpmeta><broken', 'utf-8')
    expect(readXmpSidecar(media)).toEqual({ tags: [] })
  })
})
