/**
 * Leaf × Frond · 应用级偏好读取/写入服务
 *
 * 底层是 leaf-app.db 的 app_pref_preferences（K-V），供 Frond 全局设置、
 * 启动器配置、番茄钟状态等复用；库级偏好仍走 Leaf 自己的 pref_preferences。
 */
import { prefRepository } from '../db/repos/PrefRepository'
import type { FrondLauncherConfig } from '@shared/frond/types'

export const LAUNCHER_CONFIG_KEY = 'frond.launcher.config'

export const DEFAULT_LAUNCHER_CONFIG: FrondLauncherConfig = {
  hotkey: 'Alt+Space',
  showInTray: true,
  hideOnBlur: true,
  confirmBeforeQuit: false
}

export class FrondPreferencesService {
  get(key: string): string | null {
    return prefRepository.get(key)
  }

  set(key: string, value: string): void {
    prefRepository.set(key, value)
  }

  delete(key: string): boolean {
    return prefRepository.delete(key)
  }

  getAll(): Array<{ key: string; value: string; updatedAt: number }> {
    return prefRepository.all().map((r) => ({
      key: r.key,
      value: r.value,
      updatedAt: r.updated_at
    }))
  }

  getJson<T>(key: string, fallback: T): T {
    const raw = prefRepository.get(key)
    if (!raw) return fallback
    try {
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  }

  setJson(key: string, value: unknown): void {
    prefRepository.set(key, JSON.stringify(value))
  }

  getLauncherConfig(): FrondLauncherConfig {
    return {
      ...DEFAULT_LAUNCHER_CONFIG,
      ...this.getJson<Partial<FrondLauncherConfig>>(LAUNCHER_CONFIG_KEY, {})
    }
  }

  setLauncherConfig(patch: Partial<FrondLauncherConfig>): FrondLauncherConfig {
    const next: FrondLauncherConfig = { ...this.getLauncherConfig(), ...patch }
    // 只接受合法字符串热键与布尔值，避免 UI 传入杂项破坏配置
    if (typeof next.hotkey !== 'string' || !next.hotkey.trim()) next.hotkey = 'Alt+Space'
    next.showInTray = next.showInTray !== false
    next.hideOnBlur = next.hideOnBlur !== false
    next.confirmBeforeQuit = next.confirmBeforeQuit === true
    this.setJson(LAUNCHER_CONFIG_KEY, next)
    return next
  }
}

export const frondPreferencesService = new FrondPreferencesService()
