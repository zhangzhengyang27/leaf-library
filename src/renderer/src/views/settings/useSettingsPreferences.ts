import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import {
  DISPLAY_COLOR_PROFILE_OPTIONS,
  displayColorProfileLabel,
  type DisplayColorProfile,
  type DisplayColorProfileState
} from '@shared/colorManagement'
import type { Theme } from '../../composables/useTheme'
import { loadDoubleClickAction } from '.././photos/constants/appPreferences'
import type { DoubleClickAction } from '.././photos/constants/appPreferences'
import { funnelSummary, readFunnel } from '@renderer/utils/onboardingFunnel'

export function useSettingsPreferences(ctx: SettingsCtx): SettingsCtx {
  const { setTheme, actions, router } = ctx
  // ── 常用 · 外观（Eagle 主题色板形态；Leaf 为浅色 / 深色 / 跟随系统）──

  const themeSwatches: Array<{ id: Theme; label: string; style: string }> = [
    { id: 'light', label: '浅色', style: 'background:#f5f5f5' },
    {
      id: 'dark',
      label: '深色',
      style: 'background:#1d1e21'
    },
    {
      id: 'auto',
      label: '跟随系统',
      style: 'background:linear-gradient(90deg,#f5f5f5 50%,#1d1e21 50%)'
    }
  ]

  const onSelectTheme = async (id: Theme): Promise<void> => {
    await setTheme(id)
  }

  // ── 常用 · 色彩管理（未管理 / sRGB / Display P3；切换后需重启生效）──

  const colorProfileOptions = DISPLAY_COLOR_PROFILE_OPTIONS.map((option) => ({
    label: option.label,
    value: option.id,
    description: option.description
  }))
  const displayColorProfile = ref<DisplayColorProfile>('unmanaged')
  const appliedDisplayColorProfile = ref<DisplayColorProfile>('unmanaged')
  const displayColorProfileSaving = ref(false)
  const displayRestartRequired = computed(
    () => displayColorProfile.value !== appliedDisplayColorProfile.value
  )

  function applyDisplayColorProfileState(state: DisplayColorProfileState): void {
    displayColorProfile.value = state.profile
    appliedDisplayColorProfile.value = state.appliedProfile
  }

  async function loadDisplayColorProfile(): Promise<void> {
    try {
      applyDisplayColorProfileState(await window.api.display.getColorProfile())
    } catch {
      /* 读取失败保持默认 */
    }
  }

  async function onSelectDisplayColorProfile(profile: DisplayColorProfile): Promise<void> {
    if (displayColorProfileSaving.value || profile === displayColorProfile.value) return
    displayColorProfileSaving.value = true
    try {
      const result = await window.api.display.setColorProfile(profile)
      if (!result.ok) {
        useToast().error('色彩管理设置失败', { description: result.error })
        return
      }
      applyDisplayColorProfileState(result)
      if (result.restartRequired) {
        useToast().info(`已切换为「${displayColorProfileLabel(result.profile)}」`, {
          description: '色彩配置需要重启 Leaf 后生效'
        })
      } else {
        useToast().success('色彩管理已恢复为当前生效配置')
      }
    } catch (error) {
      useToast().error('色彩管理设置失败', { description: (error as Error).message })
    } finally {
      displayColorProfileSaving.value = false
    }
  }

  async function onRestartForDisplayColorProfile(): Promise<void> {
    try {
      await window.api.display.restart()
    } catch (error) {
      useToast().error('重启失败，请手动退出后重新打开 Leaf', {
        description: (error as Error).message
      })
    }
  }

  let unsubDisplayColorProfile: (() => void) | null = null
  onMounted(() => {
    void loadDisplayColorProfile()
    unsubDisplayColorProfile = window.api.display.onColorProfileChanged((state) => {
      applyDisplayColorProfileState(state)
    })
  })
  onBeforeUnmount(() => {
    unsubDisplayColorProfile?.()
    unsubDisplayColorProfile = null
  })

  // ── 操控 · 双击文件（localStorage；PhotoGrid / PhotoListView 双击消费）──

  const dblClickAction = ref<DoubleClickAction>(loadDoubleClickAction())

  function setDblClickAction(v: DoubleClickAction): void {
    dblClickAction.value = v
    try {
      localStorage.setItem('leaf.pref.double-click-action', v)
    } catch {
      /* ignore */
    }
  }

  // ── 左栏 · 侧栏可见性（localStorage；LibraryPanel 消费）──

  const SIDEBAR_VIS_KEY = 'leaf.sidebar-visibility'
  const sidebarRows = [
    { key: 'unsorted', label: '未分类' },
    { key: 'untagged', label: '未标签' },
    { key: 'random', label: '随机模式' },
    { key: 'tag-manager', label: '标签管理' },
    { key: 'tools', label: '工具箱' },
    { key: 'trash', label: '回收站' }
  ] as const
  const sidebarRows2 = [
    { key: 'smartGroup', label: '智能文件夹组' },
    { key: 'folderGroup', label: '文件夹组' }
  ] as const
  type SidebarVisKey = (typeof sidebarRows)[number]['key'] | (typeof sidebarRows2)[number]['key']
  const sidebarVisibility = ref<Record<string, boolean>>(loadSidebarVisibility())
  function loadSidebarVisibility(): Record<string, boolean> {
    try {
      return JSON.parse(localStorage.getItem(SIDEBAR_VIS_KEY) ?? '{}') as Record<string, boolean>
    } catch {
      return {}
    }
  }
  /** 与 LibraryPanel.vis() 对齐：未设置即显示 */
  function isSidebarVisible(key: SidebarVisKey): boolean {
    return sidebarVisibility.value[key] !== false
  }
  function setSidebarVisible(key: SidebarVisKey, v: boolean): void {
    sidebarVisibility.value = { ...sidebarVisibility.value, [key]: v }
    try {
      localStorage.setItem(SIDEBAR_VIS_KEY, JSON.stringify(sidebarVisibility.value))
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent('leaf:sidebar-visibility'))
  }

  // ── 快捷键速查（只读，与 docs/SHORTCUTS.md 同步；Eagle 分组列表形态）──

  const shortcutGroups = [
    {
      name: '全局',
      rows: [
        { label: '命令面板', keys: '⌘ K' },
        { label: '聚焦搜索框', keys: '⌘ F' },
        { label: '跳到素材库', keys: '⌘ 1' },
        { label: '设置', keys: '⌘ ,' },
        { label: '开发者工具', keys: '⌥ ⌘ I' }
      ]
    },
    {
      name: '选择与导航',
      rows: [
        { label: '全选（当前视图）', keys: '⌘ A' },
        { label: '⌘ 点击 / Shift 点击', keys: '连选 / 范围连选' },
        { label: '移动高亮', keys: '↑ ↓ ← →' },
        { label: '预览高亮项', keys: 'Enter' },
        { label: '空格快速预览', keys: 'Space' },
        { label: '关预览 / 退选择', keys: 'Esc' },
        { label: '重命名选中项', keys: 'F2' },
        { label: '高级模式（检查器信息全展开）', keys: 'F8' }
      ]
    },
    {
      name: '文件',
      rows: [
        { label: '导入文件夹', keys: '⌘ O' },
        { label: '导入文件', keys: '⇧ ⌘ O' },
        { label: '新建智能收藏夹', keys: '⌥ ⌘ N' },
        { label: '创建副本（单选）', keys: '⌘ D' },
        { label: '复制文件路径', keys: '⌥ ⌘ C' },
        { label: '移入回收站', keys: '⌫' }
      ]
    },
    {
      name: '界面',
      rows: [
        { label: '显示/隐藏侧栏', keys: '⌘ B' },
        { label: '显示/隐藏筛选行', keys: '⇧ ⌘ F' },
        { label: '切换布局', keys: '⌘ \\' }
      ]
    }
  ]

  const shortcutQuery = ref('')
  // A-03：首启漏斗只读快照（进入设置页时读取；无上报）
  const funnelState = readFunnel()
  const funnelText = funnelSummary(funnelState)
  // G-14：可配置全局快捷键（默认关闭；保存后主进程立即重注册）
  const globalShortcuts = ref<{
    search: { enabled: boolean; accelerator: string }
    importFiles: { enabled: boolean; accelerator: string }
  }>({
    search: { enabled: false, accelerator: 'CommandOrControl+Shift+K' },
    importFiles: { enabled: false, accelerator: 'CommandOrControl+Shift+I' }
  })
  const globalShortcutErrors = ref<Partial<Record<'search' | 'importFiles', string>>>({})
  const globalShortcutBusy = ref(false)

  async function loadGlobalShortcuts(): Promise<void> {
    try {
      globalShortcuts.value = await window.api.getGlobalShortcuts()
    } catch {
      /* 保留默认 */
    }
  }

  async function onSaveGlobalShortcuts(): Promise<void> {
    globalShortcutBusy.value = true
    try {
      const snapshot = {
        search: { ...globalShortcuts.value.search },
        importFiles: { ...globalShortcuts.value.importFiles }
      }
      const r = await window.api.setGlobalShortcuts(snapshot)
      globalShortcutErrors.value = r.errors ?? {}
      if (r.ok) useToast().success('全局快捷键已保存')
      else useToast().warning('部分快捷键未注册，请按提示修改')
    } catch (e) {
      useToast().error('保存全局快捷键失败', { description: (e as Error).message })
    } finally {
      globalShortcutBusy.value = false
    }
  }

  // ── G-02：应用内快捷键改键（131 项：菜单/模块/工具/导航/素材/设置/效率）──
  interface ShortcutDefRow {
    id: string
    label: string
    group: string
    defaultAccelerator: string
  }
  const appShortcutDefs = ref<ShortcutDefRow[]>([])
  const appShortcutValues = ref<Record<string, string>>({})
  const appShortcutConflicts = ref<Array<{ key: string; ids: string[] }>>([])
  const appShortcutError = ref('')
  const appShortcutBusy = ref(false)

  async function loadAppShortcuts(): Promise<void> {
    try {
      const cfg = await window.api.shortcuts.getConfig()
      appShortcutDefs.value = cfg.defs
      appShortcutValues.value = cfg.values
    } catch (e) {
      appShortcutError.value = (e as Error).message
    }
  }

  async function onSaveAppShortcuts(): Promise<void> {
    appShortcutBusy.value = true
    appShortcutError.value = ''
    try {
      const r = await window.api.shortcuts.setConfig({ ...appShortcutValues.value })
      appShortcutConflicts.value = r.conflicts ?? []
      if (r.ok) {
        appShortcutValues.value = r.values
        useToast().success('快捷键已保存，即时生效')
      } else {
        appShortcutError.value = r.error ?? '存在冲突或无法识别的按键'
        useToast().warning('快捷键未保存，请按提示修改')
      }
    } catch (e) {
      appShortcutError.value = (e as Error).message
    } finally {
      appShortcutBusy.value = false
    }
  }

  async function onResetAppShortcuts(): Promise<void> {
    const r = await window.api.shortcuts.resetConfig()
    appShortcutDefs.value = r.defs
    appShortcutValues.value = r.values
    appShortcutConflicts.value = []
    appShortcutError.value = ''
    useToast().success('已恢复默认快捷键')
  }

  async function onExportAppShortcuts(): Promise<void> {
    const r = await window.api.shortcuts.exportConfig()
    if (r.ok) useToast().success('快捷键配置已导出')
  }

  async function onImportAppShortcuts(): Promise<void> {
    const r = await window.api.shortcuts.importConfig()
    if (r.canceled) return
    if (r.ok) {
      await loadAppShortcuts()
      appShortcutConflicts.value = []
      appShortcutError.value = ''
      useToast().success('快捷键配置已导入')
    } else {
      appShortcutConflicts.value = r.conflicts ?? []
      appShortcutError.value = r.error ?? '导入失败：存在冲突'
    }
  }
  const filteredShortcutGroups = computed(() => {
    const q = shortcutQuery.value.trim().toLowerCase()
    if (!q) return shortcutGroups
    return shortcutGroups
      .map((g) => ({
        ...g,
        rows: g.rows.filter((r) => r.label.toLowerCase().includes(q))
      }))
      .filter((g) => g.rows.length > 0)
  })

  // ── 通知（localStorage；useNotifications 消费，含总开关）──

  const notifyMaster = ref(loadNotifyMaster())
  function loadNotifyMaster(): boolean {
    try {
      return localStorage.getItem('leaf.notify.master') !== '0'
    } catch {
      return true
    }
  }
  function setNotifyMaster(v: boolean): void {
    notifyMaster.value = v
    try {
      localStorage.setItem('leaf.notify.master', v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  function notifyToggle(kind: 'processing' | 'update'): boolean {
    return localStorage.getItem(`leaf.notify.${kind}`) !== '0'
  }
  // 子开关做成 ref：localStorage 非响应式，直接读会导致点击后勾选框不刷新
  const notifyProcessing = ref(notifyToggle('processing'))
  const notifyUpdate = ref(notifyToggle('update'))
  function setNotify(kind: 'processing' | 'update', v: boolean): void {
    if (kind === 'processing') notifyProcessing.value = v
    else notifyUpdate.value = v
    try {
      localStorage.setItem(`leaf.notify.${kind}`, v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  // ── 密码保护：前往素材库打开密码锁弹窗 ──

  function goPrivacySettings(): void {
    actions.lockModalOpen.value = true
    router.push('/photos').catch(() => {})
  }
  return {
    themeSwatches,
    onSelectTheme,
    colorProfileOptions,
    displayColorProfile,
    displayColorProfileSaving,
    displayRestartRequired,
    loadDisplayColorProfile,
    onSelectDisplayColorProfile,
    onRestartForDisplayColorProfile,
    dblClickAction,
    setDblClickAction,
    SIDEBAR_VIS_KEY,
    sidebarRows,
    sidebarRows2,
    sidebarVisibility,
    loadSidebarVisibility,
    isSidebarVisible,
    setSidebarVisible,
    shortcutGroups,
    shortcutQuery,
    funnelState,
    funnelText,
    globalShortcuts,
    globalShortcutErrors,
    globalShortcutBusy,
    loadGlobalShortcuts,
    onSaveGlobalShortcuts,
    appShortcutDefs,
    appShortcutValues,
    appShortcutConflicts,
    appShortcutError,
    appShortcutBusy,
    loadAppShortcuts,
    onSaveAppShortcuts,
    onResetAppShortcuts,
    onExportAppShortcuts,
    onImportAppShortcuts,
    filteredShortcutGroups,
    notifyMaster,
    loadNotifyMaster,
    setNotifyMaster,
    notifyToggle,
    notifyProcessing,
    notifyUpdate,
    setNotify,
    goPrivacySettings
  }
}
