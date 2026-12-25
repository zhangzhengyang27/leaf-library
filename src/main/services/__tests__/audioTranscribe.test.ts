import { describe, expect, it } from 'vitest'
import { detectTranscriber, parseWhisperJson } from '../AudioTranscribeService'

describe('D-14 音频转写', () => {
  it('解析 Whisper JSON segments：秒转毫秒、去空文本、跳过坏段', () => {
    const cues = parseWhisperJson({
      text: '你好 世界',
      segments: [
        { start: 0, end: 1.25, text: ' 你好 ' },
        { start: 1.25, end: 2.5, text: '世界' },
        { start: 2.5, end: 3, text: '   ' },
        { start: 'x', end: 4, text: '坏段' }
      ]
    })
    expect(cues).toEqual([
      { startMs: 0, endMs: 1250, text: '你好' },
      { startMs: 1250, endMs: 2500, text: '世界' }
    ])
  })

  it('缺少 segments 时给可读错误，不返回半截结果', () => {
    expect(() => parseWhisperJson({ text: '只有全文' })).toThrow('segments')
  })

  it('未安装时返回不可用与本地安装提示（不联网）', () => {
    const info = detectTranscriber()
    expect(typeof info.available).toBe('boolean')
    if (!info.available) {
      expect(info.bin).toBeNull()
      expect(info.hint).toContain('不会上传')
    }
  })
})
