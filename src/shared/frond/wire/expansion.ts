/** Frond · 文本扩展与 Hyper Key 的 IPC / preload 共享类型 */

export interface ExpansionConfig {
  /** 总开关（默认开启；仅当存在触发词时才订阅全局按键） */
  enabled: boolean
  /** 扩展完成后是否播放系统提示音（默认关闭） */
  soundOn: boolean
}

export interface ExpansionStatus extends ExpansionConfig {
  /** 在册且 trigger 非空的片段数量 */
  triggerCount: number
  /** 全局按键钩子是否可用（macOS 未授予辅助功能权限时为 false） */
  hookAvailable: boolean
  /** 当前是否确实挂着按键监听（无触发词或已关闭时为 false） */
  listening: boolean
  /** 文本扩展实际支持情况（Windows/macOS 支持注入，Linux 支持 xdotool） */
  supported: boolean
}

export interface ExpansionProbeResult {
  received: boolean
  timeoutMs: number
  hookAvailable: boolean
}

export type QuickPressAction = 'toggle' | 'escape' | 'caps' | 'nothing'

export interface HyperKeyConfig {
  enabled: boolean
  quickPress: QuickPressAction
}

export interface HyperKeyStatus {
  config: HyperKeyConfig
  /** 仅 macOS 支持 hidutil 将 Caps Lock 重映射到 F18 */
  supported: boolean
  /** 是否为当前系统已激活（enabled 且 remap + 监听生效） */
  active: boolean
  platform: string
}

export interface HyperKeySetResult {
  ok: boolean
  config: HyperKeyConfig
  error?: string
}
