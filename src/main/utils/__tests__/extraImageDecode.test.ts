import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { join } from 'path'
import {
  isHdrPath,
  isJxlPath,
  parseDdsDimensions,
  parseHdrDimensions,
  parseJxlDimensions,
  probeExtraImageDimensions
} from '../extraImageDecode'

const RASTER_FIXTURES = fileURLToPath(new URL('./fixtures/raster/', import.meta.url))
const EXOTIC_FIXTURES = fileURLToPath(new URL('./fixtures/exotic/', import.meta.url))
const jxlFile = join(EXOTIC_FIXTURES, 'sample.jxl')
const hdrFile = join(EXOTIC_FIXTURES, 'sample.hdr')
const ddsFile = join(RASTER_FIXTURES, 'sample.dds')

describe('jxl / hdr / dds 头部尺寸探测', () => {
  it('扩展名判定', () => {
    expect(isJxlPath('a.jxl')).toBe(true)
    expect(isJxlPath('a.JXL')).toBe(true)
    expect(isJxlPath('a.png')).toBe(false)
    expect(isHdrPath('a.hdr')).toBe(true)
    expect(isHdrPath('a.HDR')).toBe(true)
    expect(isHdrPath('a.exr')).toBe(false)
  })

  it('JXL SizeHeader：64×48', () => {
    expect(parseJxlDimensions(readFileSync(jxlFile))).toEqual({ width: 64, height: 48 })
  })

  it('Radiance HDR 分辨率行：64×48', () => {
    expect(parseHdrDimensions(readFileSync(hdrFile))).toEqual({ width: 64, height: 48 })
  })

  it('DDS 文件头：64×48', () => {
    expect(parseDdsDimensions(readFileSync(ddsFile))).toEqual({ width: 64, height: 48 })
  })

  it('probeExtraImageDimensions 按扩展名分派，非专用格式返回 null', () => {
    expect(probeExtraImageDimensions(jxlFile)).toEqual({ width: 64, height: 48 })
    expect(probeExtraImageDimensions(hdrFile)).toEqual({ width: 64, height: 48 })
    expect(probeExtraImageDimensions(ddsFile)).toEqual({ width: 64, height: 48 })
    expect(probeExtraImageDimensions(join(RASTER_FIXTURES, 'sample.tga'))).toBeNull()
  })

  it('坏头部安全返回 null，不抛异常', () => {
    expect(parseDdsDimensions(Buffer.from('not a dds'))).toBeNull()
    expect(parseHdrDimensions(Buffer.from('#?RADIANCE\n'))).toBeNull()
    expect(parseJxlDimensions(Buffer.from([0xff, 0x0a, 0x00]))).toBeNull()
  })
})
