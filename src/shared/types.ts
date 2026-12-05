/**
 * Shared types for renderer ↔ main IPC payload shapes.
 * 这里放 cross-process 通用类型；具体 module 的私有类型留在各自 store / repository。
 */

/** 一条工作日志 */
export interface LogEntry {
  ts: number
  level: 'info' | 'warn' | 'error'
  scope: string
  msg: string
  stack?: string
}

export interface LogExportPayload {
  entries: LogEntry[]
  meta: {
    platform: NodeJS.Platform
    arch: string
    appVersion: string
    exportedAt: number
  }
}

/** I-13：导出前预览（只读内存 ring buffer，条目已在写入时脱敏） */
export interface LogPreview {
  total: number
  error: number
  warn: number
  info: number
  /** 最近几条，供导出前肉眼确认没有隐私残留 */
  sample: LogEntry[]
}

/** I-11：剪藏/MCP 鉴权审计（只存内存，重启清空） */
export interface ClipAuthEvent {
  at: number
  remote: string
  kind: 'unauthorized' | 'blocked'
  path: string
}

export interface ClipClientSource {
  remote: string
  lastSeen: number
  count: number
}

export interface ClipAudit {
  events: ClipAuthEvent[]
  clients: ClipClientSource[]
}

/**
 * 上报模式：
 * - 'off'   : 只保留内存 ring buffer；不落库、不写文件
 * - 'local' : 当前默认，落 log_entries + 磁盘 .log 文件，可导出
 * - 'remote': 在 local 基础上，预留远程上报通道（1.0 不实现，仅 stub）
 *
 * 用户在 Settings → 「日志 / 反馈」里切换；持久化到 pref_preferences。
 */
export type TelemetryMode = 'off' | 'local' | 'remote'

/** 文件夹删除影响预览（B-02：删除前让用户看到代价） */
export interface FolderDeleteImpact {
  /** 整棵子树文件夹数（含自身） */
  folderCount: number
  /** 子文件夹数（不含自身） */
  childFolderCount: number
  /** 子树内未删除素材数 */
  photoCount: number
  /** 子树内已在回收站的素材数（删除后会脱离文件夹） */
  trashedPhotoCount: number
}

/** 文件夹删除结果：undoToken 用于 10 秒内撤销 */
export interface FolderDeleteResult {
  ok: boolean
  undoToken?: string
  impact?: FolderDeleteImpact
}
