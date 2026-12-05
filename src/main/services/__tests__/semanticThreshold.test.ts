import { afterEach, describe, expect, it } from 'vitest'
import { SEMANTIC_MIN_SCORE, semanticMinScore } from '../ClipEmbeddingService'

const ORIGINAL = process.env.LEAF_SEMANTIC_MIN_SCORE
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.LEAF_SEMANTIC_MIN_SCORE
  else process.env.LEAF_SEMANTIC_MIN_SCORE = ORIGINAL
})

describe('D-05 语义阈值可调', () => {
  it('默认 0.41（真实 50 图评估集的两侧中间）', () => {
    delete process.env.LEAF_SEMANTIC_MIN_SCORE
    expect(semanticMinScore()).toBe(SEMANTIC_MIN_SCORE)
    expect(SEMANTIC_MIN_SCORE).toBe(0.41)
  })

  it('env 合法值覆盖，坏值回落，绝不返回 0/1 之外', () => {
    process.env.LEAF_SEMANTIC_MIN_SCORE = '0.46'
    expect(semanticMinScore()).toBe(0.46)
    process.env.LEAF_SEMANTIC_MIN_SCORE = '0'
    expect(semanticMinScore()).toBe(SEMANTIC_MIN_SCORE)
    process.env.LEAF_SEMANTIC_MIN_SCORE = '1.2'
    expect(semanticMinScore()).toBe(SEMANTIC_MIN_SCORE)
    process.env.LEAF_SEMANTIC_MIN_SCORE = 'abc'
    expect(semanticMinScore()).toBe(SEMANTIC_MIN_SCORE)
  })
})
