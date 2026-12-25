/**
 * E-20 · AI 评估集固定样本（50 图 + 20 查询 + 10 动作）
 *
 * 图片是程序生成的 5 类可控素材（红苹果/蓝车/绿叶/黄花/灰猫），每类 10 个变体，
 * 文件名/标签/标题即 ground truth；查询分 10 有目标 + 10 无目标。它不是“真实照片
 * 质量集”，但能把 AI 检索/动作回归变成固定、可 diff 的集合：每次换模型跑同一套，
 * 记录 top-5、无目标误放、动作成功率。
 *
 * 运行：`node scripts/make-ai-eval-fixtures.mjs`
 * 产物：`e2e/fixtures/ai-eval/images/*.png` + `manifest.json`
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const OUT = join(process.cwd(), 'e2e', 'fixtures', 'ai-eval')
const IMG = join(OUT, 'images')
mkdirSync(IMG, { recursive: true })

const CATEGORIES = [
  { key: 'apple', title: '红苹果', tags: ['水果', '红色', '圆形'], bg: '#fef2f2', fg: '#dc2626', query: '红苹果' },
  { key: 'car', title: '蓝色汽车', tags: ['交通工具', '蓝色', '蓝色的车'], bg: '#eff6ff', fg: '#2563eb', query: '蓝色的车' },
  { key: 'leaf', title: '绿色树叶', tags: ['植物', '绿色'], bg: '#f0fdf4', fg: '#16a34a', query: '绿色树叶' },
  { key: 'flower', title: '黄色花朵', tags: ['植物', '黄色'], bg: '#fefce8', fg: '#eab308', query: '黄色花朵' },
  { key: 'cat', title: '灰色猫咪', tags: ['动物', '灰色'], bg: '#f8fafc', fg: '#64748b', query: '灰色猫咪' }
]

function svgFor(cat, i) {
  const cx = 120 + ((i * 17) % 80) - 40
  const cy = 120 + ((i * 13) % 60) - 30
  const r = 56 + (i % 4) * 8
  const shape =
    cat.key === 'car'
      ? `<rect x="${cx - 80}" y="${cy - 30}" width="160" height="70" rx="18" fill="${cat.fg}"/>
         <circle cx="${cx - 48}" cy="${cy + 44}" r="20" fill="#334155"/>
         <circle cx="${cx + 48}" cy="${cy + 44}" r="20" fill="#334155"/>`
      : cat.key === 'leaf'
        ? `<path d="M${cx} ${cy - 80} C ${cx + 90} ${cy - 40}, ${cx + 70} ${cy + 70}, ${cx} ${cy + 80} C ${cx - 70} ${cy + 70}, ${cx - 90} ${cy - 40}, ${cx} ${cy - 80} Z" fill="${cat.fg}"/>`
        : cat.key === 'flower'
          ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cat.fg}"/>
             <circle cx="${cx}" cy="${cy}" r="${r * 0.35}" fill="#fff7ed"/>`
          : cat.key === 'cat'
            ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cat.fg}"/>
               <path d="M${cx - r} ${cy - r * 0.5} L${cx - r * 0.4} ${cy - r * 1.4} L${cx} ${cy - r * 0.7} L${cx + r * 0.4} ${cy - r * 1.4} L${cx + r} ${cy - r * 0.5} Z" fill="${cat.fg}"/>`
            : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cat.fg}"/>
               <rect x="${cx - 4}" y="${cy - r - 12}" width="8" height="18" fill="#7f1d1d"/>`
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
    <rect width="240" height="240" fill="${cat.bg}"/>
    ${shape}
    <text x="12" y="228" font-size="16" fill="#334155">${cat.title} ${String(i + 1).padStart(2, '0')}</text>
  </svg>`)
}

const images = []
for (const cat of CATEGORIES) {
  for (let i = 0; i < 10; i++) {
    const file = `${cat.key}-${String(i + 1).padStart(2, '0')}.png`
    await sharp(svgFor(cat, i)).png({ compressionLevel: 9 }).toFile(join(IMG, file))
    images.push({
      id: `${cat.key}-${i + 1}`,
      file: `images/${file}`,
      category: cat.key,
      title: `${cat.title} ${i + 1}`,
      tags: cat.tags
    })
  }
}

const queries = [
  ...CATEGORIES.map((c, i) => ({ id: `hit-${i + 1}`, text: c.query, expect: c.key })),
  ...['红苹果', '蓝色汽车', '绿色树叶', '黄色花朵', '灰色猫咪'].map((t, i) => ({
    id: `hit2-${i + 1}`,
    text: `${t} 图片`,
    expect: CATEGORIES[i].key
  })),
  ...['钢琴', '雪山', '紫色蝴蝶', '橙色篮球', '黑色键盘', '白色杯子', '红色跑车', '绿色青蛙', '黄色香蕉', '灰色大楼'].map(
    (t, i) => ({ id: `miss-${i + 1}`, text: t, expect: null })
  )
]

const actions = [
  {
    id: 'A01',
    name: '文件名清理',
    module: 'shared/filename',
    fn: 'sanitizeFileNameBase',
    input: 'a:b*c?.png',
    expect: 'a-b-c-.png'
  },
  {
    id: 'A02',
    name: 'AI 标签归一',
    module: 'shared/aiTags',
    fn: 'normalizeAiTagName',
    input: '  Red Apple  ',
    expect: 'Red Apple'
  },
  {
    id: 'A03',
    name: '颜色 hex 归一',
    module: 'shared/colorMatch',
    fn: 'normalizeColorHexes',
    input: ['#ff0000', '#FF0000', 'bad'],
    expect: ['#FF0000']
  },
  {
    id: 'A04',
    name: 'OCR 文本归一',
    module: 'shared/ocrText',
    fn: 'normalizeOcrText',
    input: '  你好  世界  第二行  ',
    expect: '你好世界第二行'
  },
  {
    id: 'A05',
    name: '批量书签解析',
    module: 'shared/bookmarkBatch',
    fn: 'normalizeBookmarkUrls',
    input: 'example.com\nhttps://example.com/',
    expect: ['https://example.com/']
  },
  {
    id: 'A06',
    name: '深链接解析',
    module: 'shared/deepLink',
    fn: 'parseDeepLink',
    input: 'leaf://item/11111111-1111-4111-8111-111111111111',
    expect: { kind: 'item', id: '11111111-1111-4111-8111-111111111111' }
  },
  {
    id: 'A07',
    name: '快捷键归一',
    module: 'shared/shortcut',
    fn: 'normalizeAccelerator',
    input: 'cmd+shift+k',
    expect: 'CmdOrCtrl+Shift+K'
  },
  {
    id: 'A08',
    name: '书签 URL 去重',
    module: 'shared/bookmarkBatch',
    fn: 'normalizeBookmarkUrls',
    input: 'https://a.com/x/\nhttps://a.com/x',
    expect: ['https://a.com/x']
  },
  {
    id: 'A09',
    name: '颜色匹配解析',
    module: 'shared/colorMatch',
    fn: 'parseColorList',
    input: '["red","#00ff00"]',
    expect: ['red', '#00ff00']
  },
  {
    id: 'A10',
    name: 'AI 标签策略清洗',
    module: 'shared/aiTags',
    fn: 'sanitizeAiTagPolicy',
    input: { maxTags: 999, minConfidence: -1 },
    expect: { blacklist: [], synonyms: {}, minConfidence: 0, maxPerPhoto: 6 }
  }
]

const manifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  note: '50 张可控素材（5 类×10 变体）+ 20 查询（10 有目标/10 无目标）+ 10 个动作；用于每次模型/prompt 变更的固定回归',
  images,
  queries,
  actions,
  metrics: {
    retrieval: ['top1', 'top5', 'missFalsePositiveRate', 'avgLatencyMs'],
    actions: ['passRate', 'p95LatencyMs']
  }
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2))
console.log(`50 图 + ${queries.length} 查询 + ${actions.length} 动作 → ${OUT}`)
