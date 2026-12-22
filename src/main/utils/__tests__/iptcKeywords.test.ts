import { describe, expect, it } from 'vitest'
import exifr from 'exifr'
import sharp from 'sharp'
import {
  extractMetadataKeywords,
  mergeKeywordTags,
  normalizeKeyword,
  repairUtf8Mojibake,
  type MetadataKeywordSource
} from '../iptcKeywords'

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const len = payload.length + 2
  return Buffer.concat([Buffer.from([0xff, marker, len >> 8, len & 0xff]), payload])
}

function iimEntry(record: number, dataset: number, data: Buffer | string): Buffer {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')
  const head = Buffer.alloc(5)
  head[0] = 0x1c
  head[1] = record
  head[2] = dataset
  head.writeUInt16BE(body.length, 3)
  return Buffer.concat([head, body])
}

async function buildMetadataJpeg(): Promise<Buffer> {
  const base = await sharp({
    create: { width: 8, height: 8, channels: 3, background: { r: 200, g: 120, b: 40 } }
  })
    .jpeg()
    .toBuffer()
  const xmpXml = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:subject><rdf:Bag><rdf:li>apple</rdf:li><rdf:li>fruit</rdf:li></rdf:Bag></dc:subject>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  const xmp = jpegSegment(
    0xe1,
    Buffer.concat([
      Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'),
      Buffer.from(xmpXml, 'utf8')
    ])
  )
  let iim = Buffer.concat([
    iimEntry(1, 90, Buffer.from([0x1b, 0x25, 0x47])),
    iimEntry(2, 25, '绿色'),
    iimEntry(2, 25, 'red'),
    iimEntry(2, 20, '旅行')
  ])
  if (iim.length % 2) iim = Buffer.concat([iim, Buffer.from([0])])
  const irbHead = Buffer.alloc(12)
  irbHead.write('8BIM', 0, 'latin1')
  irbHead.writeUInt16BE(0x0404, 4)
  irbHead.writeUInt32BE(iim.length, 8)
  const app13 = jpegSegment(
    0xed,
    Buffer.concat([Buffer.from('Photoshop 3.0\0', 'latin1'), irbHead, iim])
  )
  return Buffer.concat([base.subarray(0, 2), xmp, app13, base.subarray(2)])
}

describe('IPTC/XMP 关键字提取', () => {
  it('修复 UTF-8 被按 latin1 读出的乱码，保留合法 latin1 文本', () => {
    expect(repairUtf8Mojibake('ç»¿è\u0089²')).toBe('绿色')
    expect(repairUtf8Mojibake('café')).toBe('café')
    expect(repairUtf8Mojibake('plain')).toBe('plain')
  })

  it('合并 IPTC Keywords、SupplementalCategories、XMP subject 与 Windows XPKeywords', () => {
    const xp = Buffer.from('旅行; 海边\0', 'utf16le')
    const out = extractMetadataKeywords({
      Keywords: ['ç»¿è\u0089²', ' red ', 'RED', ''],
      SupplementalCategories: '旅行',
      subject: ['apple', 'Fruit'],
      XPKeywords: xp
    })
    expect(out).toEqual(['绿色', 'red', '旅行', 'apple', 'Fruit', '海边'])
  })

  it('关键字归一化：折叠空白、截断长度、去重上限 50', () => {
    expect(normalizeKeyword('  hello\n\t world  ')).toBe('hello world')
    expect(normalizeKeyword('x'.repeat(80))).toHaveLength(50)
    const many = Array.from({ length: 70 }, (_, i) => `kw-${i}`)
    expect(extractMetadataKeywords({ subject: many })).toHaveLength(50)
  })

  it('合并已有标签时保留原顺序与大小写，不区分大小写去重并受 50 上限约束', () => {
    expect(mergeKeywordTags(['旅行', 'Portrait'], ['portrait', '海边', '旅行'])).toEqual([
      '旅行',
      'Portrait',
      '海边'
    ])
    const existing = Array.from({ length: 49 }, (_, i) => `tag-${i}`)
    expect(mergeKeywordTags(existing, ['new-a', 'new-b'])).toHaveLength(50)
    expect(mergeKeywordTags(existing, ['new-a', 'new-b']).at(-1)).toBe('new-a')
  })

  it('真实 JPEG: exifr 解析 APP13 + XMP 后能还原中文与英文关键字', async () => {
    const buf = await buildMetadataJpeg()
    const parsed = (await exifr.parse(buf, true)) as MetadataKeywordSource
    expect(extractMetadataKeywords(parsed)).toEqual(['绿色', 'red', '旅行', 'apple', 'fruit'])
  })
})
