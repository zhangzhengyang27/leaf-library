import type { WallpaperAssessResult } from '@shared/wallpaper'
import type { WallpaperSetOptions } from '@shared/wallpaper'
import type { WallpaperSetResult } from '@shared/wallpaper'
import type {
  DisplayColorProfile,
  DisplayColorProfileSetResult,
  DisplayColorProfileState
} from '@shared/colorManagement'
import type { MiniBrowserActionResult, MiniBrowserState } from '@shared/miniBrowser'
import type { ProxySettings, ProxySettingsSetResult } from '@shared/proxySettings'

export interface CoreAPI {
  getPathForFile: (file: File) => string
  /** 设为桌面壁纸：主进程按目标屏适配（cover / 模糊底 / 原图）后设置 */
  setWallpaper: (
    filePath: string,
    screen?: 'all' | 'main' | number,
    options?: WallpaperSetOptions
  ) => Promise<WallpaperSetResult>
  /** 壁纸适配预检：每台屏一份判定结果，不改桌面也不写缓存 */
  assessWallpaper: (filePath: string) => Promise<WallpaperAssessResult>

  onAppDeepLink: (cb: (t: { kind: 'item' | 'folder'; id: string }) => void) => () => void
  takeAppDeepLink: () => Promise<{ kind: 'item' | 'folder'; id: string } | null>
  // K-05：文件关联（用 Leaf 打开）
  onAppOpenFiles: (cb: (paths: string[]) => void) => () => void
  takeAppOpenFiles: () => Promise<string[]>
  /** G-14：可配置全局快捷键（默认关闭；保存即重注册） */
  getGlobalShortcuts: () => Promise<{
    search: { enabled: boolean; accelerator: string }
    importFiles: { enabled: boolean; accelerator: string }
  }>
  setGlobalShortcuts: (config: {
    search: { enabled: boolean; accelerator: string }
    importFiles: { enabled: boolean; accelerator: string }
  }) => Promise<{
    ok: boolean
    errors: Partial<Record<'search' | 'importFiles', string>>
  }>
  onAppOpenCommandPalette: (cb: () => void) => () => void
  onAppOpenSettings: (cb: () => void) => () => void
  onAppOpenAbout: (cb: () => void) => () => void
  onAppOpenHelp: (cb: () => void) => () => void
  onAppMenuAction: (
    cb: (e: {
      action: string
      /** synthesize-shortcut 专用：要求渲染层合成 keydown（见 appMenu.editWithSynth） */
      key?: string
      code?: string
      metaKey?: boolean
      ctrlKey?: boolean
    }) => void
  ) => () => void
  display: {
    /** 读取当前色彩管理配置与已生效配置（不一致时需重启） */
    getColorProfile: () => Promise<DisplayColorProfileState>
    setColorProfile: (profile: DisplayColorProfile) => Promise<DisplayColorProfileSetResult>
    restart: () => Promise<void>
    onColorProfileChanged: (cb: (state: DisplayColorProfileState) => void) => () => void
  }

  /** 网络代理（应用级 proxy.json）：保存后即时应用到默认会话与内置迷你浏览器 */
  proxy: {
    getSettings: () => Promise<ProxySettings>
    setSettings: (settings: ProxySettings) => Promise<ProxySettingsSetResult>
  }

  miniBrowser: {
    /** 打开独立迷你浏览器窗口；已有窗口则聚焦并可选导航 */
    open: (url?: string) => Promise<boolean>
    navigate: (url: string) => Promise<MiniBrowserState>
    back: () => Promise<void>
    forward: () => Promise<void>
    reload: () => Promise<void>
    stop: () => Promise<void>
    getState: () => Promise<MiniBrowserState>
    bookmarkCurrent: () => Promise<{ ok: boolean; photoId?: string; error?: string }>
    openExternal: (url: string) => Promise<void>
    onState: (cb: (state: MiniBrowserState) => void) => () => void
    onActionResult: (cb: (result: MiniBrowserActionResult) => void) => () => void
    /** 迷你浏览器保存图片/收藏当前页后通知主窗口刷新素材池 */
    onImported: (cb: (payload: { photoId: string; filePath: string }) => void) => () => void
  }

  platform: {
    setDockBadge: (text: string | number | null) => Promise<void>
    setProgressBar: (fraction: number) => Promise<void>
    requestUserAttention: (level: 'critical' | 'informational') => Promise<void>
  }

  createNewWindow: (route: string) => Promise<boolean>
  /** F-14：双屏演示者视图（第二块屏铺满，单屏窗口化） */
}
