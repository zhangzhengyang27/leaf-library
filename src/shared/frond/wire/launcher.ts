/**
 * 启动器线格式类型（N6）。
 *
 * 只放「跨 IPC 传输的纯数据」；主进程实现仍留在 src/main。
 */

/** 云同步配置（回传时 password 恒为 ''，用 hasPassword 表示本机是否存有口令） */
export interface SyncConfig {
  url: string
  username: string
  password: string
  /** 远端目录（不含文件名），默认 /frond-launcher */
  remoteDir: string
  /** 仅回传方向：本机是否存有口令（此时 password 恒为 ''，脱敏回传） */
  hasPassword?: boolean
  /** 仅写入方向：true = 显式清除已存口令（与「留空保持原值」区分开） */
  clearPassword?: boolean
}

/** 命令使用统计（频次 × 新近排序自学习） */
export interface UsageStat {
  useCount: number
  usedAt: number
}

/** 命令别名表：commandKey → 归一化别名列表 */
export type CommandAliasMap = Record<string, string[]>
