/** D-07：搜索命中解释（字段 + 片段），主进程计算，渲染层卡片展示 */
export type SearchHitField = 'name' | 'tag' | 'note' | 'ocr' | 'doc' | 'link' | 'ext' | 'kind'

export interface SearchHit {
  field: SearchHitField
  label: string
  snippet: string
}
