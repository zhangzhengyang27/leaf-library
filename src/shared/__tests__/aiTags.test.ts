// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AI_TAG_POLICY,
  filterAiTags,
  sanitizeAiTagPolicy,
  toAiTagCandidates
} from '../aiTags'

describe('E-11 · AI 标签归一化/去重/置信度/黑名单', () => {
  it('NFC、空白折叠、大小写去重，保留首个展示名', () => {
    const tags = filterAiTags(
      ['  橘猫 ', '橘猫', 'Cafe\u0301', 'café', 'CAFÉ'],
      DEFAULT_AI_TAG_POLICY
    )
    expect(tags).toEqual(['橘猫', 'Café'])
  })

  it('同义词映射后去重，黑名单大小写不敏感', () => {
    const tags = filterAiTags(['cat', '猫咪', 'Cat', 'logo'], {
      blacklist: ['LOGO'],
      synonyms: { cat: '猫', 猫咪: '猫' },
      minConfidence: 0,
      maxPerPhoto: 10
    })
    expect(tags).toEqual(['猫'])
  })

  it('对象候选按置信度过滤，低于阈值丢弃；字符串视为 1', () => {
    const tags = filterAiTags(
      [{ name: '猫', confidence: 0.91 }, { name: '窗台', confidence: 0.2 }, '室内'],
      { ...DEFAULT_AI_TAG_POLICY, minConfidence: 0.5 }
    )
    expect(tags).toEqual(['猫', '室内'])
  })

  it('每张上限生效，默认 6 个', () => {
    const tags = filterAiTags(['a', 'b', 'c', 'd', 'e', 'f', 'g'], DEFAULT_AI_TAG_POLICY)
    expect(tags).toHaveLength(6)
  })

  it('坏策略字段收敛：负置信度归零、max 越界收敛、非数组黑名单忽略', () => {
    const p = sanitizeAiTagPolicy({
      blacklist: 'logo',
      synonyms: { Cat: ' 猫 ' },
      minConfidence: -3,
      maxPerPhoto: 999
    })
    expect(p.blacklist).toEqual([])
    expect(p.synonyms).toEqual({ cat: '猫' })
    expect(p.minConfidence).toBe(0)
    expect(p.maxPerPhoto).toBe(20)
  })

  it('候选清洗：去控制字符/尖括号/花括号/反引号，截断 20 字', () => {
    const tags = toAiTagCandidates(['<script>', '`猫`', 'a'.repeat(40), '  '])
    expect(tags.map((t) => t.name)).toEqual(['script', '猫', 'a'.repeat(20)])
  })
})
