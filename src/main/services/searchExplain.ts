/**
 * D-07：搜索命中解释
 *
 * 不改变检索结果，只在搜索页给每条结果标注「命中了哪个字段 + 片段」。
 * 词法只做轻量切分（引号短语 / 空白 / -排除 / field: 前缀），与 AST 同源但不求完整求值。
 */
import type { Photo } from '../db/repos/PhotoRepository'
import type { SearchHit, SearchHitField } from '@shared/searchTypes'

interface ExplainTerm {
  value: string
  field?: SearchHitField | 'tag'
}

const FIELD_LABELS: Record<SearchHitField, string> = {
  name: '文件名',
  tag: '标签',
  note: '备注',
  ocr: '图片文字',
  doc: '文档正文',
  link: '链接',
  ext: '扩展名',
  kind: '类型'
}

function parseTerms(query: string): ExplainTerm[] {
  const raw = query.match(/"[^"]*"|\S+/g) ?? []
  const out: ExplainTerm[] = []
  for (const token of raw) {
    let t = token
    if (t === 'OR' || t === '||' || t === '(' || t === ')') continue
    if (t.startsWith('-')) t = t.slice(1)
    t = t.replace(/^"|"$/g, '').trim()
    if (!t) continue
    const m = /^(name|tag|kind|ext|note|ocr|doc):(.+)$/i.exec(t)
    if (m) {
      out.push({
        value: m[2].toLowerCase(),
        field: m[1].toLowerCase() === 'tag' ? 'tag' : (m[1].toLowerCase() as SearchHitField)
      })
    } else {
      out.push({ value: t.toLowerCase() })
    }
  }
  return out
}

function snippetOf(value: string, term: string): string {
  const idx = value.toLowerCase().indexOf(term)
  if (idx < 0) return ''
  const start = Math.max(0, idx - 18)
  const end = Math.min(value.length, idx + term.length + 42)
  return `${start > 0 ? '…' : ''}${value.slice(start, end)}${end < value.length ? '…' : ''}`
}

export function explainSearchHits(photo: Photo, query: string): SearchHit[] {
  const terms = parseTerms(query)
  if (terms.length === 0) return []
  const fields: Array<{ field: SearchHitField; value: string }> = [
    { field: 'name', value: photo.fileName },
    { field: 'tag', value: photo.tags.join(' · ') },
    { field: 'note', value: photo.description ?? '' },
    { field: 'ocr', value: photo.ocrText ?? '' },
    { field: 'doc', value: photo.docText ?? '' },
    { field: 'link', value: photo.sourceUrl ?? '' },
    { field: 'ext', value: photo.filePath.split('.').pop() ?? '' },
    { field: 'kind', value: photo.kind }
  ]
  const hits: SearchHit[] = []
  for (const term of terms) {
    for (const f of fields) {
      if (term.field && term.field !== f.field) continue
      if (!f.value) continue
      if (hits.some((h) => h.field === f.field)) continue
      const snippet = snippetOf(f.value, term.value)
      if (!snippet) continue
      hits.push({ field: f.field, label: FIELD_LABELS[f.field], snippet })
      if (hits.length >= 3) return hits
    }
  }
  return hits
}
