/**
 * D-03：1–2 字检索的 bigram 归一化。
 *
 * FTS5 trigram 最短匹配 3 字符，2 字中文只能回退 LIKE 全表扫。这里把每条文本
 * 拆成相邻两字 token（"城市夜景" → "城市 市夜 夜景"），用 unicode61 FTS 建索引；
 * 查询 2 字时同样折成一个 bigram token，走索引命中。
 *
 * 只在字段内部取相邻对，字段之间不跨边界（由 leaf_bigram 四参数分别处理后拼接）。
 *
 * D-04：文件名与描述额外写入拼音全拼/首字母 token（如“城市夜景”→chengshiyejing / csyj），
 * 让 ASCII 查询也能命中中文素材；OCR/正文不折拼音，避免长文本拖慢写入。
 */
import { pinyinAliases, toSimplified } from './searchAlias'

export function toBigrams(text: string | null | undefined): string {
  if (!text) return ''
  const chars = [...String(text).normalize('NFKC').toLowerCase()].filter((c) => !/\s/u.test(c))
  if (chars.length < 2) return ''
  const out: string[] = []
  for (let i = 0; i < chars.length - 1; i += 1) out.push(`${chars[i]}${chars[i + 1]}`)
  return out.join(' ')
}

/** 供 SQLite 触发器调用：四个被检索字段各自出 bigram，再空格拼接 */
export function toBigramsOfFields(
  fileName: string | null | undefined,
  description: string | null | undefined,
  ocrText: string | null | undefined,
  docText: string | null | undefined
): string {
  const fields = [fileName, description, ocrText, docText]
  const bigrams = fields
    .map((v) => toBigrams(v))
    .filter(Boolean)
    .join(' ')
  // D-04：繁体内容同时写一份简体 bigram，让简体查询也能命中繁体文件名/正文。
  const simplifiedBigrams = fields
    .map((v) => toBigrams(toSimplified(v ?? '')))
    .filter(Boolean)
    .join(' ')
  // 只给文件名与描述加拼音别名；去重后拼接，避免同一 token 重复写。
  const aliases = [...new Set([...pinyinAliases(fileName), ...pinyinAliases(description)])]
  const tokens = [bigrams, simplifiedBigrams, aliases.join(' ')]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
  return [...new Set(tokens)].join(' ')
}
