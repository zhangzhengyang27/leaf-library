/**
 * D-12：OCR 语言/置信度归一与旋转择优。不启动 tesseract worker。
 */
import { describe, expect, it } from 'vitest'
import {
  OcrService,
  normalizeMinConfidence,
  normalizeOcrLanguages
} from '../OcrService'

function fakePrefs(init: Record<string, string> = {}): {
  get: (k: string) => string | null
  set: (k: string, v: string) => void
  data: Record<string, string>
} {
  const data = { ...init }
  return {
    data,
    get: (k) => data[k] ?? null,
    set: (k, v) => {
      data[k] = v
    }
  }
}

describe('OcrService D-12', () => {
  it('语言串只保留已知语言并去重，空/非法回默认', () => {
    expect(normalizeOcrLanguages('chi_sim+eng')).toBe('chi_sim+eng')
    expect(normalizeOcrLanguages('eng+eng+jpn')).toBe('eng+jpn')
    expect(normalizeOcrLanguages(['chi_tra', 'kor', 'xx'])).toBe('chi_tra+kor')
    expect(normalizeOcrLanguages('')).toBe('chi_sim+eng')
    expect(normalizeOcrLanguages(null)).toBe('chi_sim+eng')
  })

  it('置信度阈值夹到 0–100', () => {
    expect(normalizeMinConfidence('60')).toBe(60)
    expect(normalizeMinConfidence(-5)).toBe(0)
    expect(normalizeMinConfidence(200)).toBe(100)
    expect(normalizeMinConfidence('oops')).toBe(60)
  })

  it('旋转候选取置信度最高者；全空返回空结果', () => {
    expect(
      OcrService.bestOf([
        { text: 'abc', confidence: 40 },
        { text: '正确文本', confidence: 88 },
        { text: 'xyz', confidence: 60 }
      ])
    ).toEqual({ text: '正确文本', confidence: 88 })
    expect(OcrService.bestOf([])).toEqual({ text: '', confidence: 0 })
  })

  it('setLanguages 持久化并终止旧 worker；status 回传语言/阈值', () => {
    const prefs = fakePrefs()
    const svc = new OcrService(prefs, {} as never)
    expect(svc.status()).toMatchObject({
      enabled: false,
      languages: ['chi_sim', 'eng'],
      minConfidence: 60
    })
    svc.setLanguages(['jpn', 'jpn_vert'])
    expect(prefs.data['ocr:languages']).toBe('jpn+jpn_vert')
    svc.setMinConfidence(80)
    expect(prefs.data['ocr:minConfidence']).toBe('80')
    expect(svc.status().languages).toEqual(['jpn', 'jpn_vert'])
  })
})
