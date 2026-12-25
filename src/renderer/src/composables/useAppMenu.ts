/**
 * Leaf · 主进程 → 渲染端：菜单 / dock / tray 跳转统一处理
 *
 * 订阅的 channel（src/main/modules/appMenu.ts 发出）：
 * - app:openCommandPalette
 * - app:openSettings
 * - app:openAbout
 * - app:openHelp
 *
 * 调用方（App.vue）在挂载时 install() 一次；卸载时 uninstall() 释放 listener。
 */

import { useRouter } from 'vue-router'

type Unsubscribe = () => void

export function useAppMenu(): {
  install: () => Unsubscribe
} {
  function install(): Unsubscribe {
    const unsubs: Unsubscribe[] = []
    const router = useRouter()

    if (window.api?.onAppOpenCommandPalette) {
      unsubs.push(
        window.api.onAppOpenCommandPalette(() => {
          void import('./useLibraryCommandPalette').then(({ useLibraryCommandPalette }) => {
            useLibraryCommandPalette().open()
          })
        })
      )
    }
    if (window.api?.onAppOpenSettings) {
      unsubs.push(window.api.onAppOpenSettings(() => router.push('/settings')))
    }
    if (window.api?.onAppOpenAbout) {
      unsubs.push(window.api.onAppOpenAbout(() => router.push('/about')))
    }
    if (window.api?.onAppOpenHelp) {
      unsubs.push(window.api.onAppOpenHelp(() => router.push('/help')))
    }

    return () => {
      for (const u of unsubs) u()
    }
  }

  return { install }
}
