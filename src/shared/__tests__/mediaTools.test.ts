import { describe, expect, it } from 'vitest'
import {
  EXTRACT_AUDIO_FORMATS,
  IMAGE_COMPRESS_PRESETS,
  MEDIA_TOOL_LABELS,
  TRANSCODE_AUDIO_FORMATS,
  VIDEO_COMPRESS_PRESETS,
  extensionOfFile,
  formatByteSize,
  isCleanableImageFile,
  isCompressibleImageFile,
  isTerminalMediaJobState,
  parseMediaTimeToSeconds
} from '../mediaTools'

describe('mediaTools · 扩展名与格式判定', () => {
  it('extensionOfFile 兼容大小写与无扩展名', () => {
    expect(extensionOfFile('a.JPG')).toBe('jpg')
    expect(extensionOfFile('archive.tar.webp')).toBe('webp')
    expect(extensionOfFile('noext')).toBe('')
    expect(extensionOfFile('.hidden')).toBe('hidden')
  })

  it('isCompressibleImageFile 只放行位图格式', () => {
    for (const name of ['a.jpg', 'b.JPEG', 'c.png', 'd.webp', 'e.avif']) {
      expect(isCompressibleImageFile(name)).toBe(true)
    }
    for (const name of ['a.gif', 'b.svg', 'c.tiff', 'd.heic', 'e.psd', 'noext']) {
      expect(isCompressibleImageFile(name)).toBe(false)
    }
  })

  it('isCleanableImageFile 额外包含 TIFF', () => {
    expect(isCleanableImageFile('scan.tif')).toBe(true)
    expect(isCleanableImageFile('scan.TIFF')).toBe(true)
    expect(isCleanableImageFile('anim.gif')).toBe(false)
  })

  it('音频格式清单符合面板选项约定', () => {
    expect(TRANSCODE_AUDIO_FORMATS).toEqual(['mp3', 'm4a', 'flac', 'wav', 'ogg'])
    expect(EXTRACT_AUDIO_FORMATS).toEqual(['mp3', 'm4a', 'wav'])
    for (const fmt of EXTRACT_AUDIO_FORMATS) {
      expect(TRANSCODE_AUDIO_FORMATS).toContain(fmt)
    }
  })
})

describe('parseMediaTimeToSeconds', () => {
  it('支持纯秒数（含小数）', () => {
    expect(parseMediaTimeToSeconds('0')).toBe(0)
    expect(parseMediaTimeToSeconds('3.5')).toBe(3.5)
    expect(parseMediaTimeToSeconds('  12 ')).toBe(12)
  })

  it('支持 mm:ss 与 hh:mm:ss', () => {
    expect(parseMediaTimeToSeconds('00:03')).toBe(3)
    expect(parseMediaTimeToSeconds('1:30')).toBe(90)
    expect(parseMediaTimeToSeconds('1:02:03')).toBe(3723)
    expect(parseMediaTimeToSeconds('01:02:03.5')).toBe(3723.5)
  })

  it('拒绝空串、负数、非数字与越界分秒', () => {
    for (const input of ['', '   ', '-1', 'abc', '1:60', '1:99:00', '1:2:3:4', '::']) {
      expect(parseMediaTimeToSeconds(input)).toBeNull()
    }
  })
})

describe('压缩预设与任务状态', () => {
  it('图片/视频预设各 5 档且 id 唯一、参数在 IPC 校验范围内', () => {
    expect(IMAGE_COMPRESS_PRESETS.map((preset) => preset.id)).toEqual([
      'web',
      'wechat',
      'xiaohongshu',
      'avatar',
      'archive'
    ])
    expect(VIDEO_COMPRESS_PRESETS.map((preset) => preset.id)).toEqual([
      'web',
      'wechat',
      'xiaohongshu',
      'douyin',
      'archive'
    ])
    for (const preset of IMAGE_COMPRESS_PRESETS) {
      expect(preset.options.quality).toBeGreaterThanOrEqual(1)
      expect(preset.options.quality).toBeLessThanOrEqual(100)
      if (preset.options.maxEdge !== undefined) {
        expect(preset.options.maxEdge).toBeGreaterThanOrEqual(16)
        expect(preset.options.maxEdge).toBeLessThanOrEqual(20000)
      }
    }
    for (const preset of VIDEO_COMPRESS_PRESETS) {
      expect(['h264', 'hevc', 'vp9']).toContain(preset.options.codec)
      expect(preset.options.crf).toBeGreaterThanOrEqual(12)
      expect(preset.options.crf).toBeLessThanOrEqual(40)
    }
  })

  it('8 个媒体工具均有中文标签，终态判定正确', () => {
    expect(Object.keys(MEDIA_TOOL_LABELS)).toHaveLength(8)
    expect(MEDIA_TOOL_LABELS['image-compress']).toBe('图片压缩')
    expect(isTerminalMediaJobState('queued')).toBe(false)
    expect(isTerminalMediaJobState('running')).toBe(false)
    expect(isTerminalMediaJobState('done')).toBe(true)
    expect(isTerminalMediaJobState('cancelled')).toBe(true)
    expect(isTerminalMediaJobState('failed')).toBe(true)
  })
})

describe('formatByteSize', () => {
  it('按 B / KB / MB / GB 输出可读体积', () => {
    expect(formatByteSize(0)).toBe('0 B')
    expect(formatByteSize(512)).toBe('512 B')
    expect(formatByteSize(1536)).toBe('1.5 KB')
    expect(formatByteSize(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(formatByteSize(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB')
  })

  it('非法值回退为 0 B', () => {
    expect(formatByteSize(Number.NaN)).toBe('0 B')
    expect(formatByteSize(-5)).toBe('0 B')
  })
})
