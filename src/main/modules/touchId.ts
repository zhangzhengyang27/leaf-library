/**
 * Touch ID 解锁（仅 macOS）。
 *
 * 安全边界：
 * - 只有「已启用密码锁 + 用户在解锁状态主动开启 Touch ID」时才弹系统 Touch ID；
 * - biometric 成功只放行主进程会话解锁态（lockUnlockWithTouchId），不找回/不保存明文密码；
 * - 非 macOS / 无 Touch ID 硬件 / 合盖不可用 / 验证失败均返回结构化错误，UI 降级回密码解锁；
 * - 设/改密码或移除密码锁会清除 Touch ID 开关，避免沿用旧授权。
 */
import { systemPreferences } from 'electron'
import {
  buildTouchIdStatus,
  isTouchIdPlatform,
  type TouchIdSetResult,
  type TouchIdStatus,
  type TouchIdUnlockResult
} from '../../shared/touchId'
import {
  lockIsEnabled,
  lockSetTouchIdEnabled,
  lockTouchIdEnabled,
  lockUnlockWithTouchId
} from '../services/PhotosLockService'

export interface TouchIdRuntime {
  platform: string
  canPrompt: () => boolean
  prompt: (reason: string) => Promise<void>
  setEnabled: (enabled: boolean) => void
  enabled: () => boolean
  isLockEnabled: () => boolean
  unlock: () => boolean
}

function defaultRuntime(): TouchIdRuntime {
  const isMac = process.platform === 'darwin'
  return {
    platform: process.platform,
    canPrompt: () =>
      isMac &&
      typeof systemPreferences?.canPromptTouchID === 'function' &&
      systemPreferences.canPromptTouchID(),
    prompt: (reason) => systemPreferences.promptTouchID(reason),
    setEnabled: lockSetTouchIdEnabled,
    enabled: lockTouchIdEnabled,
    isLockEnabled: lockIsEnabled,
    unlock: lockUnlockWithTouchId
  }
}

let runtimeOverride: TouchIdRuntime | null = null

/** 单测注入用；传 null 恢复真实 runtime */
export function setTouchIdRuntimeForTest(runtime: TouchIdRuntime | null): void {
  runtimeOverride = runtime
}

function runtime(): TouchIdRuntime {
  return runtimeOverride ?? defaultRuntime()
}

export function getTouchIdStatus(): TouchIdStatus {
  const rt = runtime()
  return buildTouchIdStatus({
    platform: rt.platform,
    canPrompt: rt.canPrompt(),
    enabled: rt.enabled()
  })
}

export function setTouchIdEnabled(enabled: boolean): TouchIdSetResult {
  const rt = runtime()
  if (enabled) {
    if (!isTouchIdPlatform(rt.platform)) {
      return { ok: false, error: 'Touch ID 解锁仅支持 macOS', status: getTouchIdStatus() }
    }
    if (!rt.isLockEnabled()) {
      return { ok: false, error: '请先启用密码锁', status: getTouchIdStatus() }
    }
    if (!rt.canPrompt()) {
      return {
        ok: false,
        error: '当前 Mac 未配备 Touch ID 或 Touch ID 不可用',
        status: getTouchIdStatus()
      }
    }
  }
  try {
    rt.setEnabled(enabled)
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      status: getTouchIdStatus()
    }
  }
  return { ok: true, status: getTouchIdStatus() }
}

export async function unlockWithTouchId(): Promise<TouchIdUnlockResult> {
  const rt = runtime()
  if (!isTouchIdPlatform(rt.platform)) {
    return { ok: false, code: 'unsupported', error: 'Touch ID 解锁仅支持 macOS' }
  }
  if (!rt.isLockEnabled()) {
    return { ok: false, code: 'not-enabled', error: '尚未启用密码锁' }
  }
  if (!rt.enabled()) {
    return { ok: false, code: 'disabled', error: '未开启 Touch ID 解锁' }
  }
  if (!rt.canPrompt()) {
    return {
      ok: false,
      code: 'unavailable',
      error: '当前 Mac 未配备 Touch ID 或 Touch ID 不可用，请使用密码解锁'
    }
  }
  try {
    await rt.prompt('解锁 Leaf 素材库')
  } catch {
    return { ok: false, code: 'failed', error: 'Touch ID 验证未通过或已取消' }
  }
  rt.unlock()
  return { ok: true }
}
