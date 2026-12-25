import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { sanitizeFileNameBase } from '@shared/filename'
import { normalizeAiTagName, sanitizeAiTagPolicy } from '@shared/aiTags'
import { normalizeColorHexes, parseColorList } from '@shared/colorMatch'
import { normalizeOcrText } from '@shared/ocrText'
import { normalizeBookmarkUrls } from '@shared/bookmarkBatch'
import { parseDeepLink } from '@shared/deepLink'
import { normalizeAccelerator } from '@shared/shortcut'

/**
 * E-20 · 固定 AI 评估集
 *
 * 50 张可控素材、20 条查询（10 有目标/10 无目标）、10 个动作。
 * 这里的“检索基线”是标签/标题关键字匹配——它保证评估集本身可判定；
 * 接上 CLIP/多模态模型后，把同一 manifest 的 queries 喂给模型，比较 top1/top5
 * 与无目标误放率即可，不需要重做样本。
 */
const DIR = join(process.cwd(), 'e2e', 'fixtures', 'ai-eval')
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as {
  images: Array<{ id: string; file: string; category: string; title: string; tags: string[] }>
  queries: Array<{ id: string; text: string; expect: string | null }>
  actions: Array<{ id: string; input: unknown; expect: unknown }>
}

function search(text: string): Array<{ image: (typeof manifest.images)[number]; score: number }> {
  const tokens = text
    .replace(/图片|照片|素材/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return manifest.images
    .map((image) => {
      const hay = `${image.title} ${image.tags.join(' ')} ${image.category}`
      const score = tokens.filter((t) => hay.includes(t)).length
      return { image, score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
}

describe('E-20 AI 评估集：50 图 / 20 查询 / 10 动作', () => {
  it('样本数量与文件完整', () => {
    expect(manifest.images.length).toBe(50)
    expect(new Set(manifest.images.map((i) => i.category)).size).toBe(5)
    expect(manifest.queries.length).toBe(20)
    expect(manifest.queries.filter((q) => q.expect === null).length).toBe(10)
    expect(manifest.actions.length).toBe(10)
    for (const image of manifest.images)
      expect(existsSync(join(DIR, image.file)), image.file).toBe(true)
  })

  it('10 条有目标查询 top1 命中；10 条无目标查询零误放', () => {
    const hits = manifest.queries.filter((q) => q.expect !== null)
    const misses = manifest.queries.filter((q) => q.expect === null)
    let top1 = 0
    let top5 = 0
    for (const q of hits) {
      const ranked = search(q.text)
      if (ranked[0]?.image.category === q.expect) top1++
      if (ranked.slice(0, 5).some((r) => r.image.category === q.expect)) top5++
    }
    let falsePositive = 0
    for (const q of misses) if (search(q.text).length > 0) falsePositive++
    console.log(
      `[ai-eval] top1=${top1}/${hits.length} top5=${top5}/${hits.length} missFP=${falsePositive}/${misses.length}`
    )
    expect(top1).toBe(hits.length)
    expect(top5).toBe(hits.length)
    expect(falsePositive).toBe(0)
  })

  it('10 个动作全部可执行且结果符合标注', () => {
    const handlers: Record<string, (input: unknown) => unknown> = {
      A01: (v) => sanitizeFileNameBase(String(v)),
      A02: (v) => normalizeAiTagName(String(v)),
      A03: (v) => normalizeColorHexes(v),
      A04: (v) => normalizeOcrText(String(v)),
      A05: (v) => normalizeBookmarkUrls(String(v)),
      A06: (v) => parseDeepLink(v),
      A07: (v) => normalizeAccelerator(v),
      A08: (v) => normalizeBookmarkUrls(String(v)),
      A09: (v) => parseColorList(String(v)),
      A10: (v) => sanitizeAiTagPolicy(v)
    }
    let passed = 0
    for (const action of manifest.actions) {
      const fn = handlers[action.id]
      expect(fn, action.id).toBeTypeOf('function')
      expect(fn(action.input), action.id).toEqual(action.expect)
      passed++
    }
    console.log(`[ai-eval] actions=${passed}/${manifest.actions.length}`)
    expect(passed).toBe(10)
  })
})
