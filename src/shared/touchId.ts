/**
 * Touch ID 解锁的共享类型与纯逻辑（仅 macOS）。
 * 主进程用 Electron systemPreferences.promptTouchID 完成 biometric 验证，
 * 其余平台返回 unsupported 并让 UI 走密码解锁的降级路径。
 */
export interface TouchIdStatus {
  /** NodeJS.Platform：darwin / win32 / linux … */
  platform: string
  /** 是否 macOS */
  supported: boolean
  /** 当前是否可弹出 Touch ID 提示（配备 Touch ID 且可用） */
  available: boolean
  /** 用户是否已为素材库密码锁开启 Touch ID 解锁 */
  enabled: boolean
}

export type TouchIdUnlockErrorCode =
  'unsupported' | 'not-enabled' | 'disabled' | 'unavailable' | 'failed'

export interface TouchIdUnlockResult {
  ok: boolean
  code?: TouchIdUnlockErrorCode
  error?: string
}

export interface TouchIdSetResult {
  ok: boolean
  error?: string
  status: TouchIdStatus
}

export function isTouchIdPlatform(platform: string): boolean {
  return platform === 'darwin'
}

export function buildTouchIdStatus(input: {
  platform: string
  canPrompt: boolean
  enabled: boolean
}): TouchIdStatus {
  const supported = isTouchIdPlatform(input.platform)
  return {
    platform: input.platform,
    supported,
    available: supported && input.canPrompt,
    enabled: supported && input.enabled
  }
}
