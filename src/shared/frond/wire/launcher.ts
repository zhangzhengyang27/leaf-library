/** 命令使用统计（频次 × 新近排序自学习） */
export interface UsageStat {
  useCount: number
  usedAt: number
}

/** 命令别名表：commandKey → 归一化别名列表 */
export type CommandAliasMap = Record<string, string[]>
