#!/usr/bin/env node
/**
 * E-20 真实照片评估集：从 Wikimedia Commons 拉 5 类 × 10 张 CC 授权照片，
 * 统一裁成 512×512 JPEG，生成与合成集同构的 manifest。
 *
 * 用法：node scripts/make-ai-eval-real.mjs
 * 输出：e2e/fixtures/ai-eval-real/{images,manifest.json}
 * 说明：只用于本地评估，不随安装包分发；每张图的来源页写在 manifest.source。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const OUT = join(process.cwd(), 'e2e', 'fixtures', 'ai-eval-real')
const UA = 'LeafLibraryEval/1.0 (local test; contact: leaf@example.invalid)'
const CATEGORIES = [
  { key: 'apple', query: 'red apple fruit', title: '红苹果' },
  { key: 'car', query: 'blue car', title: '蓝色汽车' },
  { key: 'leaf', query: 'green leaf plant', title: '绿色树叶' },
  { key: 'flower', query: 'yellow flower', title: '黄色花朵' },
  { key: 'cat', query: 'grey cat', title: '灰色猫咪' }
]

async function search(query) {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search' +
    `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}` +
    '&gsrlimit=20&gsrnamespace=6&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=960&format=json'
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`search ${query}: HTTP ${res.status}`)
  const json = await res.json()
  return Object.values(json.query?.pages ?? {})
    .map((p) => ({
      title: p.title,
      url: p.imageinfo?.[0]?.thumburl,
      page: p.imageinfo?.[0]?.descriptionurl,
      license: p.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value ?? ''
    }))
    .filter((p) => p.url && /\.(jpe?g|png)$/i.test(p.title))
}

async function main() {
  mkdirSync(join(OUT, 'images'), { recursive: true })
  const images = []
  for (const cat of CATEGORIES) {
    const hits = await search(cat.query)
    let n = 0
    for (const hit of hits) {
      if (n >= 10) break
      try {
        const res = await fetch(hit.url, { headers: { 'User-Agent': UA } })
        if (!res.ok) continue
        const buf = Buffer.from(await res.arrayBuffer())
        const id = `${cat.key}-${String(n + 1).padStart(2, '0')}`
        const file = `images/${id}.jpg`
        await sharp(buf)
          .resize(512, 512, { fit: 'cover', position: 'attention' })
          .jpeg({ quality: 86 })
          .toFile(join(OUT, file))
        images.push({
          id,
          file,
          category: cat.key,
          title: `${cat.title} ${n + 1}`,
          tags: [cat.title.replace(/\d+$/, '')],
          source: hit.page,
          license: hit.license
        })
        n++
      } catch (err) {
        console.warn(`skip ${hit.title}: ${err.message}`)
      }
    }
    console.log(`${cat.key}: ${n}/10`)
    if (n < 10) throw new Error(`${cat.key} 只拿到 ${n} 张，检查 Commons 搜索`)
  }
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    note: '50 张 Wikimedia Commons 真实照片（5 类×10），CC 授权；查询/指标与合成集一致',
    images,
    queries: [
      { id: 'hit-1', text: '红苹果', expect: 'apple' },
      { id: 'hit-2', text: '蓝色的车', expect: 'car' },
      { id: 'hit-3', text: '绿色树叶', expect: 'leaf' },
      { id: 'hit-4', text: '黄色花朵', expect: 'flower' },
      { id: 'hit-5', text: '灰色猫咪', expect: 'cat' },
      { id: 'hit2-1', text: '红苹果 图片', expect: 'apple' },
      { id: 'hit2-2', text: '蓝色汽车 图片', expect: 'car' },
      { id: 'hit2-3', text: '绿色树叶 图片', expect: 'leaf' },
      { id: 'hit2-4', text: '黄色花朵 图片', expect: 'flower' },
      { id: 'hit2-5', text: '灰色猫咪 图片', expect: 'cat' },
      { id: 'miss-1', text: '钢琴', expect: null },
      { id: 'miss-2', text: '雪山', expect: null },
      { id: 'miss-3', text: '紫色蝴蝶', expect: null },
      { id: 'miss-4', text: '橙色篮球', expect: null },
      { id: 'miss-5', text: '黑色键盘', expect: null },
      { id: 'miss-6', text: '白色杯子', expect: null },
      { id: 'miss-7', text: '红色跑车', expect: null },
      { id: 'miss-8', text: '绿色青蛙', expect: null },
      { id: 'miss-9', text: '黄色香蕉', expect: null },
      { id: 'miss-10', text: '灰色大楼', expect: null }
    ]
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`done: ${images.length} images -> ${OUT}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
