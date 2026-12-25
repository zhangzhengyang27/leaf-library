import { ref } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

export type RouteLoadingVariant =
  | 'default'
  | 'editor'
  | 'recorder-record'
  | 'recorder-history'
  | 'recorder-playback'
  | 'recorder-clip'
  | 'capture'

/**
 * 路由切换骨架屏状态。
 *
 * 原先由 App.vue 的 <Suspense> 承接异步路由组件；Vue 3 的 Suspense 仍是实验特性，
 * 会在控制台刷实验 API 与槽位单根节点警告。改为路由守卫 + RouteLoading：
 * 跨路由切换超过延迟阈值才显示骨架，同路由查询变化不闪。
 */
export const routeLoadingState = ref<{ variant: RouteLoadingVariant } | null>(null)

let loadingTimer: ReturnType<typeof setTimeout> | undefined

function clearLoadingTimer(): void {
  if (loadingTimer !== undefined) {
    clearTimeout(loadingTimer)
    loadingTimer = undefined
  }
}

function loadingVariantForRoute(name: unknown): RouteLoadingVariant {
  switch (String(name ?? '')) {
    case 'snippets':
      return 'editor'
    case 'screenRecorderRecord':
      return 'recorder-record'
    case 'screenRecorderHistory':
      return 'recorder-history'
    case 'screenRecorderPlayback':
      return 'recorder-playback'
    case 'screenRecorderClip':
      return 'recorder-clip'
    case 'screenshot':
    case 'screenshotCapture':
      return 'capture'
    default:
      return 'default'
  }
}

/**
 * Leaf 素材库 · 路由表（独立版）
 *
 * 素材库是主应用：`/` 直接落到素材库；settings/about 为应用级页面。
 */
const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior(_to, _from, savedPosition) {
    const scrollContainer =
      document.querySelector<HTMLElement>('.App-router') ??
      document.querySelector<HTMLElement>('.app-scroll')
    if (!scrollContainer) return { top: 0 }
    scrollContainer.scrollTop = savedPosition?.top ?? 0
    return { top: 0 }
  },
  routes: [
    {
      path: '/',
      redirect: '/photos'
    },
    {
      path: '/photos',
      name: 'photos',
      component: () => import('../views/photos/index.vue')
    },
    {
      path: '/tags',
      name: 'tags',
      component: () => import('../views/tags/index.vue')
    },
    {
      path: '/tools',
      name: 'tools',
      component: () => import('../views/tools/index.vue')
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../views/SettingsView.vue')
    },
    {
      path: '/stats',
      name: 'stats',
      component: () => import('../views/stats/index.vue')
    },
    {
      path: '/presenter',
      name: 'presenter',
      component: () => import('../views/presenter/PresenterView.vue')
    },
    {
      path: '/snippets',
      name: 'snippets',
      component: () => import('../views/frond/SnippetsPage.vue')
    },
    {
      path: '/pomodoro',
      name: 'pomodoro',
      component: () => import('../views/frond/PomodoroPage.vue')
    },
    {
      path: '/ai',
      name: 'ai',
      component: () => import('../views/frond/AiChatPage.vue')
    },
    {
      path: '/notes',
      name: 'notes',
      component: () => import('../views/frond/NotesPage.vue')
    },
    {
      path: '/reminders',
      name: 'reminders',
      component: () => import('../views/frond/RemindersPage.vue')
    },
    {
      path: '/calendar',
      name: 'calendar',
      component: () => import('../views/frond/CalendarPage.vue')
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../views/AboutView.vue')
    },
    {
      path: '/mini-browser',
      name: 'miniBrowser',
      component: () => import('../views/MiniBrowserView.vue')
    },
    {
      path: '/help',
      name: 'help',
      component: () => import('../views/HelpView.vue')
    }
  ]
})

router.beforeEach((to, from) => {
  clearLoadingTimer()
  // 同一路由只改查询/锚点：组件已挂载，不需要骨架屏
  if (to.name && from.name && to.name === from.name) {
    routeLoadingState.value = null
    return
  }
  const variant = loadingVariantForRoute(to.name)
  const delay = variant.startsWith('recorder') || variant === 'capture' ? 160 : 120
  loadingTimer = setTimeout(() => {
    loadingTimer = undefined
    routeLoadingState.value = { variant }
  }, delay)
})

router.afterEach(() => {
  clearLoadingTimer()
  routeLoadingState.value = null
})

router.onError(() => {
  clearLoadingTimer()
  routeLoadingState.value = null
})

export default router
