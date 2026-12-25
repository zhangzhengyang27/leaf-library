import { BrowserWindow } from 'electron'
import type { PreferencesDataStore } from '../stores/PreferencesDataStore'

import { safeHandle } from '../ipc/utils'
export function registerPreferencesIpcHandlers(preferencesStore: PreferencesDataStore): void {
  // 获取编辑器设置
  safeHandle('preferences:getEditorSettings', () => {
    return preferencesStore.getEditorSettings()
  })

  // 更新编辑器设置
  safeHandle(
    'preferences:updateEditorSettings',
    (_event, updates: Partial<import('../stores/PreferencesDataStore').EditorSettings>) => {
      return preferencesStore.updateEditorSettings(updates)
    }
  )

  // 获取主题设置
  safeHandle('preferences:getTheme', () => {
    return preferencesStore.getTheme()
  })

  // 设置主题。入参白名单校验（审查 P3-21）：任意值曾被持久化并广播给全部窗口，
  // 坏值落库后读取静默回退 auto，用户设置丢失且无告警
  safeHandle('preferences:setTheme', (_event, theme: 'light' | 'dark' | 'auto') => {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'auto') {
      throw new Error('invalid theme value')
    }
    preferencesStore.setTheme(theme)
    // B4 修复：向所有窗口广播主题变更，否则多窗口场景下各窗口主题不一致
    // （渲染端 useTheme 通过 onThemeChanged 订阅）
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('theme:changed', theme)
      }
    }
  })

  // 获取所有偏好设置
  safeHandle('preferences:getPreferences', () => {
    return preferencesStore.getPreferences()
  })

  // onboarding 状态
  safeHandle('preferences:isOnboardingCompleted', () => {
    return preferencesStore.isOnboardingCompleted()
  })
  safeHandle('preferences:setOnboardingCompleted', () => {
    preferencesStore.setOnboardingCompleted()
  })
  safeHandle('preferences:resetOnboarding', () => {
    preferencesStore.resetOnboarding()
  })

  // onboarding 阶段收藏模块
  safeHandle('preferences:getFavoriteModules', () => {
    return preferencesStore.getFavoriteModules()
  })
  safeHandle('preferences:setFavoriteModules', (_event, ids: string[]) => {
    preferencesStore.setFavoriteModules(ids)
  })

  // 导入时 IPTC/XMP 关键字自动转标签（默认开启）
  safeHandle('preferences:getMetadataKeywordsAsTags', () => {
    return preferencesStore.isMetadataKeywordsAsTagsEnabled()
  })
  safeHandle('preferences:setMetadataKeywordsAsTags', (_event, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new Error('invalid metadata keywords setting')
    return preferencesStore.setMetadataKeywordsAsTags(enabled)
  })
}
