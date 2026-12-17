import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { detectTranscriber, transcribeAudioFile } from '../AudioTranscribeService'

/**
 * D-14 · 1 小时音频端到端（手动门）
 *
 * 会真跑 ffmpeg 解码 + 本机 Whisper，耗时数分钟，所以默认跳过；
 * 发布前/换模型时执行：
 *   $env:LEAF_TRANSCRIBE_E2E='1'; pnpm exec vitest run src/main/services/__tests__/audioTranscribeE2E.test.ts
 * 样本：`e2e/fixtures/audio-1h/audio-1h.m4a`（6 段语音 + 静音，59:51）
 */
const FILE = join(process.cwd(), 'e2e', 'fixtures', 'audio-1h', 'audio-1h.m4a')
const enabled = process.env.LEAF_TRANSCRIBE_E2E === '1' && existsSync(FILE)

describe.skipIf(!enabled)('D-14 一小时音频转写', () => {
  it(
    '59 分钟素材能转出可搜索文本与跨时段时间码',
    async () => {
      const info = detectTranscriber()
      expect(info.available, info.hint).toBe(true)
      const cues = await transcribeAudioFile(FILE, { language: 'en', timeoutMs: 30 * 60_000 })
      const text = cues.map((c) => c.text).join('\n')
      console.log(`[audio-1h] cues=${cues.length} chars=${text.length} last=${cues.at(-1)?.endMs}`)
      expect(cues.length).toBeGreaterThan(50)
      expect(text).toMatch(/Segment\s*1/i)
      expect(text).toMatch(/Semantic Search/i)
      expect(cues[0].startMs).toBeLessThan(10_000)
      expect(cues.at(-1)!.endMs).toBeGreaterThan(50 * 60_000)
      // 时间码单调，不出现负值/倒序
      for (let i = 0; i < cues.length; i++) {
        expect(cues[i].endMs).toBeGreaterThanOrEqual(cues[i].startMs)
        if (i > 0) expect(cues[i].startMs).toBeGreaterThanOrEqual(cues[i - 1].startMs)
      }
    },
    30 * 60_000
  )
})
