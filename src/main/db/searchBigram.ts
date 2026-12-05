/**
 * D-03：1–2 字检索的 bigram 归一化。
 *
 * FTS5 trigram 最短匹配 3 字符，2 字中文只能回退 LIKE 全表扫。这里把每条文本
 * 拆成相邻两字 token（"城市夜景" → "城市 市夜 夜景"），用 unicode61 FTS 建索引；
 * 查询 2 字时同样折成一个 bigram token，走索引命中。
 *
 * 只在字段内部取相邻对，字段之间不跨边界（由 leaf_bigram 四参数分别处理后拼接）。
 */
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
  return [fileName, description, ocrText, docText]
    .map((v) => toBigrams(v))
    .filter(Boolean)
    .join(' ')
}
