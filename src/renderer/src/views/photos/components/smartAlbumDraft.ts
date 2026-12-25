/**
 * SmartAlbumModal · 规则键集合、条件组行草稿与值型转换（纯函数，无组件状态）。
 * 从 SmartAlbumModal.vue 拆出，行为保持不变。
 */
import type { SmartAlbumRules } from '../../../types/photo'
import type { SmartAlbumRuleGroup } from '@shared/smartAlbumRules'

/** 表单有控件、由表单负责写回的规则键；不在其中的原样带走（passthrough） */
export const OWNED_RULE_KEYS: Array<keyof SmartAlbumRules> = [
  'match',
  'tags',
  'kinds',
  'favorite',
  'minRating',
  'formats',
  'fileExtsInclude',
  'fileExtsExclude',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'keyword',
  'colorHue',
  'colorClose',
  'minFileSize',
  'maxFileSize',
  'minDurationMs',
  'maxDurationMs',
  'sourceUrl',
  'sourceUrlExact',
  'descriptionKeyword',
  'descriptionExact',
  'folderIds',
  'folderExcludeIds',
  'ratingsInclude',
  'ratingsExclude',
  'modifiedFrom',
  'modifiedTo',
  'importedFrom',
  'importedTo',
  'takenFrom',
  'takenTo',
  'tagNamesAny',
  'tagNamesAll',
  'tagNamesExact',
  'tagNamesExclude',
  'untaggedOnly',
  'thumbFailed',
  'annotationFilter',
  'shapesInclude',
  'shapesExclude',
  'ratioWidth',
  'ratioHeight',
  'resolutionMin',
  'excludeKeyword',
  'semanticQuery',
  // D-023 算子补齐：顶层有控件的键（between 四键与拍摄/修改 within 无顶层控件——
  // 顶层沿用 min/max 对与日期区间，故不入此表，脏规则经 passthrough 原样保留）
  'nameBeginsWith',
  'nameEndsWith',
  'nameRegex',
  'descriptionEmpty',
  'descriptionHasContent',
  'importedWithinDays',
  // D-022 条件组：由下方组容器接管（无组时不出该键，旧规则保存后形状不变）
  'groups',
  // 快照字段：编辑器不呈现它，但 passthrough 不能把它丢掉（下次保存要带走的是 semanticQuery）
  'semanticIds'
]

/** 未接管键的中文标签（界面要念得出，别让用户以为条件凭空消失）。
 * 只收没有编辑器控件的键：folderExcludeIds / ratingsInclude / ratingsExclude
 * 已有控件接管，进这张表反而是死条目 */
export const RULE_LABEL: Record<string, string> = {
  searchKeyword: '搜索关键词',
  searchScopes: '搜索范围',
  advancedAst: '高级搜索语法',
  fileExtsExclude: '排除扩展名',
  tags: '标签（按 id）',
  notesKeyword: '注释关键词',
  urlKeyword: '链接关键词',
  // D-023：between 四键与拍摄/修改 within 只有组内控件，顶层出现时念出来（原样保留）
  widthBetween: '宽度介于',
  heightBetween: '高度介于',
  fileSizeBetween: '大小介于',
  durationMsBetween: '时长介于',
  takenWithinDays: '拍摄于过去 N 天',
  modifiedWithinDays: '修改于过去 N 天'
}

// ── D-022 条件组（形状 v2）：组容器 + 组内规则行 ──
// 顶层表单继续编辑「基础条件」（顶层 rules）；条件组是与之并存的显式 groups。
// 组内规则行走「键 select + 值控件」的通用行（值型按 GROUP_RULE_DEFS 分发），
// 覆盖不到的键进 group.extra 原样保留（顶层 passthrough 的组级同款兜底）。

export interface GroupRowDraft {
  key: string
  value: string | number | boolean | null
}
export interface GroupDraft {
  match: 'any' | 'all'
  not: boolean
  rows: GroupRowDraft[]
  /** 组内暂不支持编辑的键，保存时原样带回 */
  extra: Record<string, unknown>
}

/** Eagle 的「30 组 × 30 条件」口径；距引擎组节点闸（SMART_ALBUM_MAX_NODES = 300）余量充足 */
export const MAX_GROUPS = 30
export const MAX_GROUP_ROWS = 30
export const DEFAULT_ROW_KEY = 'keyword'

export type GroupValueKind = 'bool' | 'num' | 'text' | 'list' | 'enum' | 'between'
export interface GroupRuleDef {
  key: keyof SmartAlbumRules
  label: string
  kind: GroupValueKind
  /** enum 行的下拉选项 */
  options?: Array<{ value: number | string; label: string }>
  /** num 行的单位换算：界面 KB/秒 → 引擎 字节/毫秒（between 行同用） */
  scale?: number
  placeholder?: string
}

export const GROUP_RULE_DEFS: GroupRuleDef[] = [
  { key: 'keyword', label: '文件名/描述含', kind: 'text', placeholder: '如 海报' },
  { key: 'excludeKeyword', label: '排除关键词', kind: 'text', placeholder: '如 临时' },
  // ── D-023 算子补齐（组内单行表达；正则行即时校验，非法禁保存） ──
  { key: 'nameBeginsWith', label: '文件名开头为', kind: 'text', placeholder: '如 IMG_' },
  { key: 'nameEndsWith', label: '文件名结尾为', kind: 'text', placeholder: '如 .png' },
  {
    key: 'nameRegex',
    label: '文件名正则',
    kind: 'text',
    placeholder: '如 ^IMG_\\d+\\.png$'
  },
  { key: 'descriptionEmpty', label: '注释没有内容', kind: 'bool' },
  { key: 'descriptionHasContent', label: '注释有内容', kind: 'bool' },
  { key: 'widthBetween', label: '宽度介于 (px)', kind: 'between' },
  { key: 'heightBetween', label: '高度介于 (px)', kind: 'between' },
  { key: 'fileSizeBetween', label: '大小介于 (KB)', kind: 'between', scale: 1024 },
  { key: 'durationMsBetween', label: '时长介于 (秒)', kind: 'between', scale: 1000 },
  { key: 'importedWithinDays', label: '添加于过去 N 天', kind: 'num', placeholder: '天数' },
  { key: 'takenWithinDays', label: '拍摄于过去 N 天', kind: 'num', placeholder: '天数' },
  { key: 'modifiedWithinDays', label: '修改于过去 N 天', kind: 'num', placeholder: '天数' },
  { key: 'favorite', label: '仅收藏', kind: 'bool' },
  {
    key: 'minRating',
    label: '最低评分',
    kind: 'enum',
    options: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${'★'.repeat(n)} 起` }))
  },
  {
    key: 'annotationFilter',
    label: '标注',
    kind: 'enum',
    options: [
      { value: 'any', label: '有标注' },
      { value: 'none', label: '无标注' }
    ]
  },
  { key: 'minWidth', label: '最小宽度 px', kind: 'num' },
  { key: 'minHeight', label: '最小高度 px', kind: 'num' },
  { key: 'maxWidth', label: '最大宽度 px', kind: 'num' },
  { key: 'maxHeight', label: '最大高度 px', kind: 'num' },
  { key: 'minFileSize', label: '最小大小 (KB)', kind: 'num', scale: 1024 },
  { key: 'maxFileSize', label: '最大大小 (KB)', kind: 'num', scale: 1024 },
  { key: 'minDurationMs', label: '最短时长 (秒)', kind: 'num', scale: 1000 },
  { key: 'maxDurationMs', label: '最长时长 (秒)', kind: 'num', scale: 1000 },
  {
    key: 'resolutionMin',
    label: '分辨率下限（短边）',
    kind: 'enum',
    options: [
      { value: 1280, label: '≥1280（1K）' },
      { value: 1920, label: '≥1920（2K）' },
      { value: 3840, label: '≥3840（4K）' }
    ]
  },
  { key: 'fileExtsInclude', label: '扩展名包含', kind: 'list', placeholder: 'png, jpg' },
  { key: 'fileExtsExclude', label: '扩展名排除', kind: 'list', placeholder: 'gif, tmp' },
  { key: 'tagNamesAny', label: '标签名（任一）', kind: 'list', placeholder: '逗号分隔' },
  { key: 'tagNamesAll', label: '标签名（全部）', kind: 'list', placeholder: '逗号分隔' },
  { key: 'tagNamesExact', label: '标签名（完全一致）', kind: 'list', placeholder: '逗号分隔' },
  { key: 'tagNamesExclude', label: '标签名（排除）', kind: 'list', placeholder: '逗号分隔' },
  { key: 'untaggedOnly', label: '仅看未标签', kind: 'bool' }
]

export const rowDef = (key: string): GroupRuleDef | undefined =>
  GROUP_RULE_DEFS.find((d) => d.key === key)
export const groupExtraKeys = (g: GroupDraft): string[] => Object.keys(g.extra)

export function defaultValueFor(def: GroupRuleDef): string | number | boolean | null {
  if (def.kind === 'bool') return true
  if (def.kind === 'num') return null
  if (def.kind === 'enum') return def.options?.[0]?.value ?? ''
  return ''
}

// ── D-023 between 行：值以 'min~max' 文本承载，两个数字输入各持一半 ──
export function betweenParts(row: GroupRowDraft): [string, string] {
  const parts = typeof row.value === 'string' ? row.value.split('~') : []
  return [parts[0] ?? '', parts[1] ?? '']
}
export function setBetweenPart(row: GroupRowDraft, idx: 0 | 1, raw: string): void {
  const parts = betweenParts(row)
  parts[idx] = raw
  row.value = `${parts[0]}~${parts[1]}`
}

/** 组内 list 行的拆分：trim 逗号分段；扩展名键再归一成无点小写（与顶层 fileExtsInclude 同口径） */
export function splitListValue(def: GroupRuleDef, raw: string): string[] {
  const arr = raw
    .split(/[,，、]/)
    .map((x) => x.trim())
    .filter(Boolean)
  const isExt = def.key === 'fileExtsInclude' || def.key === 'fileExtsExclude'
  return isExt ? arr.map((x) => x.replace(/^\./, '').toLowerCase()) : arr
}

/** 一行草稿 → 规则键值；空值（未填/未勾）返回 undefined = 该行不下发 */
export function rowToRuleValue(def: GroupRuleDef, row: GroupRowDraft): unknown {
  const v = row.value
  switch (def.kind) {
    case 'bool':
      return v === true ? true : undefined
    case 'num': {
      const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0
      if (n <= 0) return undefined
      return def.scale ? n * def.scale : n
    }
    case 'enum':
      return v === '' || v === null || v === undefined ? undefined : v
    case 'text': {
      const s = typeof v === 'string' ? v.trim() : ''
      return s === '' ? undefined : s
    }
    case 'list': {
      if (typeof v !== 'string') return undefined
      const arr = splitListValue(def, v)
      return arr.length > 0 ? arr : undefined
    }
    case 'between': {
      // 值形态 'min~max'（两个数字输入拼接的中间态允许留空）；两端齐且 hi≥lo 才下发
      if (typeof v !== 'string') return undefined
      const [loRaw, hiRaw] = v.split('~')
      if (loRaw === '' || hiRaw === '') return undefined
      const lo = Number(loRaw)
      const hi = Number(hiRaw)
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo || hi <= 0) return undefined
      return def.scale ? [Math.round(lo * def.scale), Math.round(hi * def.scale)] : [lo, hi]
    }
  }
}

/** 已存组规则 → 行草稿 + 兜底集：描述表管得了的键进行，其余原样留在 extra */
export function rowsFromGroupRules(rules: Record<string, unknown>): {
  rows: GroupRowDraft[]
  extra: Record<string, unknown>
} {
  const rest: Record<string, unknown> = { ...rules }
  const rows: GroupRowDraft[] = []
  for (const def of GROUP_RULE_DEFS) {
    const v = rest[def.key]
    if (v === undefined || v === null) continue
    let consumed: string | number | boolean | null | undefined
    if (def.kind === 'bool' && typeof v === 'boolean') consumed = v
    else if (def.kind === 'num' && typeof v === 'number' && Number.isFinite(v))
      consumed = def.scale ? Math.round((v / def.scale) * 100) / 100 : v
    else if (def.kind === 'enum' && def.options?.some((o) => o.value === v))
      consumed = v as string | number
    else if (def.kind === 'text' && typeof v === 'string') consumed = v
    else if (def.kind === 'list' && Array.isArray(v) && v.every((x) => typeof x === 'string'))
      consumed = (v as string[]).join(', ')
    else if (
      def.kind === 'between' &&
      Array.isArray(v) &&
      v.length === 2 &&
      v.every((x) => typeof x === 'number' && Number.isFinite(x))
    )
      consumed = (v as number[])
        .map((x) => (def.scale ? Math.round((x / def.scale) * 100) / 100 : x))
        .join('~')
    if (consumed === undefined) continue // 键认识、值型不认识 → 留在 extra 不动
    rows.push({ key: def.key, value: consumed })
    delete rest[def.key]
  }
  return { rows, extra: rest }
}

/** 组草稿 → v2 组形状（match 显式写出；not 仅在取反时出现） */
export function serializeGroup(g: GroupDraft): SmartAlbumRuleGroup {
  const rules: Record<string, unknown> = { ...g.extra }
  for (const row of g.rows) {
    const def = rowDef(row.key)
    const v = def ? rowToRuleValue(def, row) : row.value
    if (v !== undefined) rules[row.key] = v
  }
  const out: SmartAlbumRuleGroup = { match: g.match, rules: rules as SmartAlbumRules }
  if (g.not) out.not = true
  return out
}

export const TAG_LOGICS = [
  { key: 'all', label: '全部包含' },
  { key: 'any', label: '任一' },
  { key: 'exact', label: '完全相同' }
] as const

export const SHAPE_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'landscape', label: '横图' },
  { key: 'portrait', label: '竖图' },
  { key: 'square', label: '方形' },
  { key: 'panoramic', label: '细长横' },
  { key: 'panoramicPortrait', label: '细长竖' }
]

// ── 精确评分多选（引擎 ratingsInclude/ratingsExclude；0 = 尚未评分） ──
// 顺序对齐 FilterBar 评分弹层：星级行在前、「尚未评分」最后
export const RATING_OPTIONS = [1, 2, 3, 4, 5, 0]
export function ratingOptionLabel(r: number): string {
  if (r === 0) return '尚未评分'
  return '★'.repeat(r) + '☆'.repeat(5 - r)
}

/**
 * 'yyyy-mm-dd' → 本地日界的 ms。
 * 不能用 new Date('2026-09-01')：ISO 短日期串按 **UTC** 解析，在 UTC+8 上等于当天 08:00，
 * 用户选「9 月 1 日起」会把当天 0 点到 8 点之间导入的素材静默排除掉
 * （endOfDay 时补到当天最后一毫秒，保持"含所选这天"的语义）。
 */
export function localDayMs(str: string, endOfDay = false): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str)
  if (!m) return null
  const base = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
  return endOfDay ? base + 86_399_000 : base
}

export function toDateInputValue(ms?: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
