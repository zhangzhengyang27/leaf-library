/**
 * TitleBar 视图操作：缩略图档位、视图历史前进后退、顶部「＋」导入菜单。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed } from 'vue'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useTitleBarViewActions(deps: {
  tabs: {
    active: { thumbSize: 'sm' | 'md' | 'lg' | 'xl' }
    persist: () => void
    back: () => void
    forward: () => void
  }
  route: { path: string }
  router: { push: (path: string) => Promise<unknown> }
  menu: { open: (...args: any[]) => void }
  actions: {
    handleImportFolder: () => unknown
    handleImportFiles: () => unknown
    bookmarkModalOpen: { value: boolean }
  }
  runInLib: (fn: () => void) => void
}) {
  const { tabs, route, router, menu, actions, runInLib } = deps

  // ── 缩略图大小三件套（− 滑块 + 数值，4 档）──

  const THUMB_STEPS = ['sm', 'md', 'lg', 'xl'] as const
  const thumbStep = computed({
    get: () => THUMB_STEPS.indexOf(tabs.active.thumbSize),
    set: (v: number) => {
      tabs.active.thumbSize = THUMB_STEPS[v] ?? 'md'
      tabs.persist()
    }
  })
  function thumbDec(): void {
    if (thumbStep.value > 0) thumbStep.value = thumbStep.value - 1
  }
  function thumbInc(): void {
    if (thumbStep.value < THUMB_STEPS.length - 1) thumbStep.value = thumbStep.value + 1
  }

  // ── 视图历史 ──

  function goBack(): void {
    tabs.back()
    if (route.path !== '/photos') router.push('/photos').catch(() => {})
  }
  function goForward(): void {
    tabs.forward()
    if (route.path !== '/photos') router.push('/photos').catch(() => {})
  }

  // ── ＋ 添加菜单（Eagle：工具栏第二颗按钮）──

  function openImportMenu(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    menu.open(
      rect.left,
      rect.bottom + 4,
      [
        { key: 'folder', label: '导入文件夹…', icon: 'context-menu/ic-import-local' },
        { key: 'files', label: '导入文件…', icon: 'ic_add' },
        { key: 'd1', divider: true },
        { key: 'bookmark', label: '收藏网址…', icon: 'context-menu/ic-import-links' }
      ],
      (key) => {
        if (key === 'folder') void actions.handleImportFolder()
        else if (key === 'files') void actions.handleImportFiles()
        else if (key === 'bookmark')
          // 弹窗宿主在 /photos 视图（审查 P2-23）：非 photos 路由先切回
          runInLib(() => (actions.bookmarkModalOpen.value = true))
      }
    )
  }

  return { thumbStep, thumbDec, thumbInc, goBack, goForward, openImportMenu }
}
