/**
 * D-04：搜索别名（拼音 / 繁简 / 同义词 / 轻量拼写纠错）。
 *
 * 设计约束：
 * - 拼音与繁简是**查询侧扩展**，不引入第二套内容索引；拼音 token 写进已有的
 *   bigram 内容（`photo_bigram_content`），2 字及以上 ASCII 查询可直接命中；
 * - 繁简只覆盖常见设计/文件用字，不冒充 OpenCC；未收录的字保持原样；
 * - 同义词只做小表（海报/poster、标志/logo 等），避免把搜索变成不可解释的扩张；
 * - 拼写纠错只在零结果时对文件名 token 做汉明距离 ≤1 的兜底，且有 5,000 行上限。
 */
import { pinyin } from 'pinyin-pro'

/** 常见繁体 → 简体（只收设计素材里高频的字，按需补） */
const TRAD_TO_SIMP: Record<string, string> = {
  裏: '里',
  裡: '里',
  臺: '台',
  灣: '湾',
  龍: '龙',
  門: '门',
  車: '车',
  馬: '马',
  鳥: '鸟',
  魚: '鱼',
  風: '风',
  雲: '云',
  電: '电',
  話: '话',
  學: '学',
  國: '国',
  會: '会',
  說: '说',
  時: '时',
  間: '间',
  長: '长',
  開: '开',
  關: '关',
  東: '东',
  紅: '红',
  綠: '绿',
  藍: '蓝',
  黃: '黄',
  銀: '银',
  錢: '钱',
  鐵: '铁',
  聽: '听',
  寫: '写',
  讀: '读',
  書: '书',
  買: '买',
  賣: '卖',
  這: '这',
  們: '们',
  個: '个',
  來: '来',
  對: '对',
  麼: '么',
  樣: '样',
  圖: '图',
  報: '报',
  標: '标',
  誌: '志',
  設: '设',
  計: '计',
  顏: '颜',
  色: '色',
  畫: '画',
  筆: '笔',
  記: '记',
  號: '号',
  檔: '档',
  案: '案'
}

export function toSimplified(text: string): string {
  let out = ''
  for (const ch of text) out += TRAD_TO_SIMP[ch] ?? ch
  return out
}

/** 查询侧同义词（双向展开：表里任一侧命中都补另一侧） */
const SYNONYMS: Array<[string, string]> = [
  ['海报', 'poster'],
  ['标志', 'logo'],
  ['图标', 'icon'],
  ['字体', 'font'],
  ['截图', 'screenshot'],
  ['背景', 'background'],
  ['插画', 'illustration'],
  ['照片', 'photo'],
  ['图片', 'image'],
  ['视频', 'video'],
  ['音频', 'audio'],
  ['文档', 'document']
]

export function synonymVariants(query: string): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: string[] = []
  for (const [a, b] of SYNONYMS) {
    if (q === a || q.includes(a)) out.push(q.replace(a, b))
    else if (q === b || q.includes(b)) out.push(q.replace(b, a))
  }
  return [...new Set(out.filter((v) => v && v !== q))].slice(0, 3)
}

/** 把一段文本折成拼音全拼/首字母 token；英文按单字符切，结果仍是原词 */
export function pinyinAliases(text: string | null | undefined): string[] {
  if (!text) return []
  const src = String(text).slice(0, 200)
  const clean = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const aliasesOfParts = (parts: string[]): string[] => {
    const filtered = parts.filter((s) => s.length > 0)
    if (filtered.length === 0) return []
    const full = filtered.join('')
    const initials = filtered.map((s) => s[0]).join('')
    return [...new Set([full, initials])].filter((t) => t.length >= 2)
  }
  const aliasesOf = (part: string): string[] => {
    if (!part) return []
    try {
      const arr = pinyin(part, { toneType: 'none', type: 'array' }) as string[]
      return aliasesOfParts(arr.map(clean))
    } catch {
      return []
    }
  }
  // 文件名里的“素材-000123-城市夜景”按分隔符拆段：每段各出一份拼音，
  // 这样 chengshi 能命中段首，而不是只能从整个文件名开头匹配。
  // 优化：pinyin(src) 返回与码点一一对齐的数组，一次调用后按段切片复用，
  // 不再对整串 + 每个分段重复调用 pinyin-pro（N 段原先要 N+1 次）。
  const codePoints = [...src]
  const segments: string[][] = []
  try {
    const arr = pinyin(src, { toneType: 'none', type: 'array' }) as string[]
    if (arr.length === codePoints.length) {
      let current: string[] = []
      for (let i = 0; i < codePoints.length; i += 1) {
        if (/[\p{L}\p{N}]/u.test(codePoints[i]!)) {
          current.push(clean(arr[i]!))
        } else if (current.length > 0) {
          segments.push(current)
          current = []
        }
      }
      if (current.length > 0) segments.push(current)
      const out = new Set<string>(aliasesOfParts(arr.map(clean)))
      for (const seg of segments) for (const alias of aliasesOfParts(seg)) out.add(alias)
      return [...out]
    }
  } catch {
    /* 落到逐段调用兜底 */
  }
  const fallbackSegments = src.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const out = new Set<string>(aliasesOf(src))
  for (const segment of fallbackSegments) for (const alias of aliasesOf(segment)) out.add(alias)
  return [...out]
}

/** 查询词折成 bigram/别名 FTS 的 token：去掉空白与标点，保留字母数字汉字 */
export function queryToken(text: string): string {
  return [...text.normalize('NFKC').toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join('')
}

/** 零结果时的轻量纠错：与候选词编辑距离 ≤1（仅 ASCII，长度 ≥4） */
export function nearestWord(query: string, candidates: Iterable<string>): string | null {
  const q = query.toLowerCase()
  if (!/^[a-z0-9]{4,}$/.test(q)) return null
  for (const raw of candidates) {
    const c = raw.toLowerCase()
    if (c === q || Math.abs(c.length - q.length) > 1) continue
    if (editDistanceAtMostOne(q, c)) return c
  }
  return null
}

/** 只判断编辑距离是否 ≤1：等长替换 / 一次插入 / 一次删除 */
function editDistanceAtMostOne(a: string, b: string): boolean {
  let i = 0
  let j = 0
  let diff = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1
      j += 1
      continue
    }
    diff += 1
    if (diff > 1) return false
    if (a.length > b.length) i += 1
    else if (a.length < b.length) j += 1
    else {
      i += 1
      j += 1
    }
  }
  return diff + (a.length - i) + (b.length - j) <= 1
}
