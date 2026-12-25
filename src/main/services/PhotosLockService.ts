import { safeStorage } from 'electron'
import { prefRepository } from '../db/repos/PrefRepository'

/**
 * PhotosLockService — 素材库密码锁（六期）。
 *
 * 口令经 safeStorage（macOS Keychain / Windows DPAPI / Linux libsecret）加密后存
 * pref_preferences，不存明文、不存哈希——校验即解密比对。
 * safeStorage 不可用（无 Keychain 等环境）时明确报错，不静默降级为明文存储。
 * 上锁范围是素材库视图（渲染层锁屏），素材文件本身不加密（与 Eagle 行为一致）。
 */

const KEY = 'photos.lock.password.v1'
const TOUCH_ID_KEY = 'photos.lock.touchid.enabled.v1'

/**
 * 主进程会话解锁态：进程启动默认锁定（启用锁时）。UI 的 locked ref 只是镜像，
 * 协议/MCP/ClipServer 一律以这里为准，避免「UI 锁了但 API 还能读」。
 */
let sessionUnlocked = false

/** 锁启用且当前会话未解锁 → 拒绝素材读取/写入 */
export function isLibraryLocked(): boolean {
  return lockIsEnabled() && !sessionUnlocked
}

/** UI「立即锁定」：清掉会话解锁态（不动已存密码） */
export function lockLock(): void {
  sessionUnlocked = false
}

/** verify 失败退避（审查 P2-4）：主进程侧防暴力破解，内存计数即可 */
const verifyAttempts = { fails: 0, blockedUntil: 0 }
const VERIFY_MAX_FAILS = 5
const VERIFY_BACKOFF_MS = 30_000

/** 是否已启用锁 */
export function lockIsEnabled(): boolean {
  return prefRepository.get(KEY) != null
}

/** 设置/修改口令。主进程侧强制：已设密码时必须先 verify 旧密码（审查 P2-4） */
export function lockSetPassword(password: string, oldPassword?: string): void {
  if (!password) throw new Error('密码不能为空')
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统不支持安全存储（Keychain/DPAPI），无法启用密码锁')
  }
  if (lockIsEnabled() && !lockVerify(oldPassword ?? '')) {
    throw new Error('修改密码需先验证当前密码')
  }
  prefRepository.set(KEY, safeStorage.encryptString(password).toString('base64'))
  // 设/改密码后关闭 Touch ID 解锁，避免密码变更后沿用旧的生物识别授权
  prefRepository.delete(TOUCH_ID_KEY)
  // 设/改密码后立刻回到锁定态：UI 的 changed 会显示锁屏
  sessionUnlocked = false
}

/** Touch ID 解锁开关（仅存偏好，macOS 可用性由主进程 touchId 模块判定） */
export function lockTouchIdEnabled(): boolean {
  return prefRepository.get(TOUCH_ID_KEY) === '1'
}

export function lockSetTouchIdEnabled(enabled: boolean): void {
  if (enabled && !lockIsEnabled()) throw new Error('请先启用密码锁')
  prefRepository.set(TOUCH_ID_KEY, enabled ? '1' : '0')
}

/** Touch ID 验证成功后的会话放行（仅由主进程 touchId 模块在系统认证成功后调用） */
export function lockUnlockWithTouchId(): boolean {
  if (!lockIsEnabled()) {
    sessionUnlocked = true
    return true
  }
  verifyAttempts.fails = 0
  verifyAttempts.blockedUntil = 0
  sessionUnlocked = true
  return true
}

/** 校验；未启用锁时恒为 true（无需解锁）。连续失败进入退避（审查 P2-4） */
export function lockVerify(password: string): boolean {
  const raw = prefRepository.get(KEY)
  if (raw == null) {
    sessionUnlocked = true
    return true
  }
  if (verifyAttempts.blockedUntil > Date.now()) return false
  let ok = false
  try {
    ok = safeStorage.decryptString(Buffer.from(raw, 'base64')) === password
  } catch {
    ok = false
  }
  if (!ok) {
    verifyAttempts.fails += 1
    if (verifyAttempts.fails >= VERIFY_MAX_FAILS) {
      verifyAttempts.blockedUntil = Date.now() + VERIFY_BACKOFF_MS
      verifyAttempts.fails = 0
    }
  } else {
    verifyAttempts.fails = 0
    verifyAttempts.blockedUntil = 0
    sessionUnlocked = true
  }
  return ok
}

/** 关闭锁（需验旧口令） */
export function lockClear(password: string): boolean {
  if (!lockVerify(password)) return false
  prefRepository.delete(KEY)
  prefRepository.delete(TOUCH_ID_KEY)
  sessionUnlocked = true
  return true
}
