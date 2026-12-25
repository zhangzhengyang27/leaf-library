/**
 * E-19 · 自然语言“找 + 做”的**受限**解析器
 *
 * 刻意不做自由文本 Planner：所有写动作都必须落到已有的、有确认/撤销的入口，
 * 解析器只负责把一句中文映射成 1 个动作或 1 个搜索词，绝不直接执行、绝不批量猜测。
 * - 查询类：`找/搜索/筛选 + 关键词` → 交给现有搜索（关键词/语义/筛选器）；
 * - 动作类：评分/收藏/加标签/移动/删除/导出/重命名 → 只回 action id，
 *   由命令面板调用既有事件（选中为空时既有入口自己会提示）。
 * 解析不出来返回 unknown，由 UI 显示“没听懂”，不降级成危险动作。
 */
export type NlActionId = 'rate' | 'favorite' | 'tag' | 'move' | 'delete' | 'export' | 'rename'

export type NlCommand =
  | { kind: 'search'; text: string }
  | { kind: 'action'; action: NlActionId; value?: string | number }
  | { kind: 'unknown' }

const SEARCH_PREFIX = /^(?:帮我)?(?:找|找找|搜索|查找|搜|筛选|看看|列出)\s*/u
const RATE = /(?:评分|打分|评星|设为)\s*([1-5])\s*星/u
const TAG = /(?:添加?标签|加标签|加上标签|打标签|标记为)\s*[:：]?\s*(.+)$/u
const MOVE = /(?:移动到|移到|放进)\s*[:：]?\s*(.+)$/u

export function parseNlCommand(raw: string): NlCommand {
  const text = raw.trim()
  if (!text) return { kind: 'unknown' }

  if (SEARCH_PREFIX.test(text)) {
    // 保留颜色/类型/标签等检索词，只去掉“图片/素材/照片”这类泛词
    const q = text
      .replace(SEARCH_PREFIX, '')
      .replace(/[的地得]?(?:图片|素材|照片)$/u, '')
      .trim()
    return q ? { kind: 'search', text: q } : { kind: 'unknown' }
  }

  const rate = RATE.exec(text)
  if (rate) return { kind: 'action', action: 'rate', value: Number(rate[1]) }
  if (/^(?:取消)?收藏|加到收藏|移出收藏/u.test(text) && text.length <= 8)
    return { kind: 'action', action: 'favorite' }
  const tag = TAG.exec(text)
  if (tag) return { kind: 'action', action: 'tag', value: tag[1].trim() }
  const move = MOVE.exec(text)
  if (move) return { kind: 'action', action: 'move', value: move[1].trim() }
  if (/^(?:删除|删掉|移到回收站)/u.test(text)) return { kind: 'action', action: 'delete' }
  if (/^(?:导出|导出选中)/u.test(text)) return { kind: 'action', action: 'export' }
  if (/^(?:重命名|批量重命名|改名)/u.test(text)) return { kind: 'action', action: 'rename' }
  return { kind: 'unknown' }
}

/** 给 UI 的一行说明；写动作统一提示“需先选中”，避免用户以为会全库执行 */
export function describeNlCommand(cmd: NlCommand): string {
  if (cmd.kind === 'search') return `搜索：${cmd.text}`
  if (cmd.kind === 'unknown') return '没听懂这条指令'
  const labels: Record<NlActionId, string> = {
    rate: `评分：${cmd.value ?? 0} 星`,
    favorite: '收藏：切换选中素材',
    tag: `标签：${cmd.value ?? ''}（需先选中）`,
    move: `移动：${cmd.value ?? ''}（需先选中）`,
    delete: '删除：选中素材（需先选中）',
    export: '导出：选中素材（需先选中）',
    rename: '批量重命名（需先选中）'
  }
  return labels[cmd.action]
}
