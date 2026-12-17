import type { WallpaperAssessResult } from '@shared/wallpaper'
import type { WallpaperSetOptions } from '@shared/wallpaper'
import type { WallpaperSetResult } from '@shared/wallpaper'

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
  platform: {
    setDockBadge: (text: string | number | null) => Promise<void>
    setProgressBar: (fraction: number) => Promise<void>
    requestUserAttention: (level: 'critical' | 'informational') => Promise<void>
  }

  createNewWindow: (route: string) => Promise<boolean>
  /** F-14：双屏演示者视图（第二块屏铺满，单屏窗口化） */
}
