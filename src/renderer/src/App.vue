<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { currentLocale } from './i18n'
import RouteLoading from './components/RouteLoading.vue'
import { routeLoadingState } from './router'
import { NButton, NCheckbox, NConfigProvider, NMessageProvider, NModal, NSpace } from 'naive-ui'
import AppShell from './components/shell/AppShell.vue'
import OnboardingWizard from './components/OnboardingWizard.vue'
import NaiveFeedbackBridge from './components/NaiveFeedbackBridge.vue'
import GlobalPromptModal from './components/GlobalPromptModal.vue'
import { useNaiveTheme } from './composables/useNaiveTheme'
import { useAppMenu } from './composables/useAppMenu'
import { installTrackpadSwipe } from './composables/useTrackpadGesture'
import { useLibraryUI } from './composables/useLibraryUI'
import { useLibraryTabs, type LibraryLayout } from './stores/libraryTabs'
import { usePhotoActions } from './views/photos/composables/usePhotoActions'
import { usePhotoSelection } from './views/photos/composables/usePhotoSelection'
import { useDuplicateScan } from './views/photos/composables/useDuplicateScan'
import { useTheme } from './composables/useTheme'
import { useToast } from './composables/useToast'
import { usePhotoData } from './views/photos/composables/usePhotoData'
import { usePhotoImport } from './views/photos/composables/usePhotoImport'
import { useDialogs } from './views/photos/composables/useDialogs'
import { playNotificationSound } from './composables/useNotificationSounds'

// 代码审查：全局二次确认 / 输入弹窗（tags 等非 photos 路由也能调用 requestConfirm/requestPrompt）
const { pendingConfirm, confirmChecked, confirming, runConfirmed, cancelConfirm } = useDialogs()

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

// D-034：Naive UI 全局主题 / 语言（跟随 html.dark 与 vue-i18n）
const {
  theme: naiveTheme,
  themeOverrides: naiveThemeOverrides,
  locale: naiveLocale,
  dateLocale: naiveDateLocale
} = useNaiveTheme()

/**
 * 哪些路由不显示 AppShell（顶栏 + 侧边栏）：
 * - screenshotCapture：截图捕获层，沉浸式覆盖
 * - screenRecorderClip：录屏剪辑画布，沉浸式
 * - miniBrowser：独立迷你浏览器小窗的工具栏页
 */
const HIDE_SHELL_ROUTES = new Set<string>([
  'screenshotCapture',
  'screenRecorderClip',
  'presenter',
  'miniBrowser'
])

const showShell = computed(() => !HIDE_SHELL_ROUTES.has(String(route.name || '')))

// G-04：读屏路由播报（无 router meta 的旧路由用兜底文案）
const ROUTE_LABEL_KEYS: Record<string, string> = {
  photos: 'routes.photos',
  tags: 'routes.tags',
  tools: 'routes.tools',
  stats: 'routes.stats',
  settings: 'routes.settings',
  snippets: 'routes.snippets',
  pomodoro: 'routes.pomodoro',
  notes: 'routes.notes',
  reminders: 'routes.reminders',
  duplicateGroups: 'routes.duplicateGroups',
  screenshotCapture: 'routes.screenshotCapture',
  screenRecorderClip: 'routes.screenRecorderClip'
}
const routeAnnouncement = ref('')
watch(
  () => [route.fullPath, currentLocale()] as const,
  () => {
    const key = ROUTE_LABEL_KEYS[String(route.name || '')]
    const label = key ? t(key) : t('routes.fallback')
    nextTick(() => {
      routeAnnouncement.value = label
    })
  },
  { immediate: true }
)

/**
 * 十五轮 C14：选择/批量类菜单动作依赖 photos 视图挂载的弹层与选中态，
 * 在其它路由触发时先切回 /photos 再执行。
 */
function runInLibrary(fn: () => void): void {
  void (async () => {
    if (String(route.name || '') !== 'photos') await router.push('/photos')
    fn()
  })()
}

// A-03：首启向导（主进程 preferences 记录完成态，重装/换库不会重复弹）
const onboardingOpen = ref(false)
const onboardingBusy = ref(false)

async function checkOnboarding(): Promise<void> {
  try {
    const done = await window.api.preferences.isOnboardingCompleted()
    onboardingOpen.value = !done
  } catch {
    onboardingOpen.value = false
  }
}

async function finishOnboarding(): Promise<void> {
  if (onboardingBusy.value) return
  onboardingBusy.value = true
  try {
    await window.api.preferences.setOnboardingCompleted()
  } catch {
    /* 偏好写失败不阻塞进入应用，下次启动再弹一次 */
  } finally {
    onboardingBusy.value = false
    onboardingOpen.value = false
  }
}

async function onboardingCreateSmart(): Promise<void> {
  await finishOnboarding()
  await router.push('/photos')
  await nextTick()
  usePhotoActions().openSmartAlbumModal(null)
}

async function onboardingOpenAi(): Promise<void> {
  await finishOnboarding()
  await router.push({ path: '/settings', query: { tab: 'ai' } })
}

async function onboardingOpenExtension(): Promise<void> {
  await finishOnboarding()
  await router.push({ path: '/settings', query: { tab: 'clip' } })
}

// 订阅主进程菜单 / dock / tray 跳转指令
let uninstallAppMenu: (() => void) | null = null
// 截图入库刷新订阅的取消函数
let unbindScreenshotImported: (() => void) | null = null
let unbindExtensionImported: (() => void) | null = null
let uninstallMiniBrowserImported: (() => void) | null = null
let uninstallTrackpad: (() => void) | null = null
let uninstallMenuAction: (() => void) | null = null
let uninstallOpenFiles: (() => void) | null = null
let uninstallFrondNavigate: (() => void) | null = null
onMounted(() => {
  void checkOnboarding()
  uninstallAppMenu = useAppMenu().install()
  uninstallFrondNavigate = window.api.frond.launcher.onNavigate((target) => {
    void router.push(target)
  })

  // 截图入库联动：遮罩窗是独立渲染进程，主窗口监听入库事件刷新素材池
  unbindScreenshotImported = window.api.screenshot.onImported(() => {
    playNotificationSound('screenshot')
    void usePhotoData().refreshAllPools()
  })
  // 浏览器扩展收藏入库：刷新素材池并播放收藏提示音
  unbindExtensionImported = window.api.photos.onExtensionImported(() => {
    playNotificationSound('extension-collect')
    void usePhotoData().refreshAllPools()
  })

  // 迷你浏览器保存图片/收藏当前页同样走独立窗口，入库后刷新主窗口素材池
  if (String(route.name || '') !== 'miniBrowser') {
    uninstallMiniBrowserImported = window.api.miniBrowser.onImported(() => {
      void usePhotoData().refreshAllPools()
    })
  }

  // D-012 原生菜单动作（文件导入 / 查找 / 标签 / 显示）
  // 注意：这里不能在回调里调 useRouter()——IPC 回调执行时无组件实例，
  // inject 会返回 undefined（外层 setup 的 router 闭包捕获即可）
  uninstallMenuAction = window.api.onAppMenuAction((e) => {
    const { action } = e
    const ui = useLibraryUI()
    switch (action) {
      case 'import-folder':
        void usePhotoActions().handleImportFolder()
        break
      case 'import-files':
        void usePhotoActions().handleImportFiles()
        break
      case 'bookmark':
        // 弹窗宿主在 /photos 视图（审查 P2-23）：非 photos 路由下先切回，
        // 否则菜单无反应且 modalOpen 残留导致回跳后突然弹窗
        runInLibrary(() => {
          usePhotoActions().bookmarkModalOpen.value = true
        })
        break
      case 'new-smart':
        runInLibrary(() => usePhotoActions().openSmartAlbumModal(null))
        break
      case 'focus-search':
        document.getElementById('library-search')?.focus()
        break
      // G-14：托盘「最近」子菜单，复用主窗口既有视图
      case 'recent-added':
        runInLibrary(() => useLibraryTabs().setView('recent', '最近添加'))
        break
      case 'recent-viewed':
        runInLibrary(() => useLibraryTabs().setView('recents', '最近查看'))
        break
      case 'synthesize-shortcut': {
        // 编辑菜单加速键（⌘C/⌘X/⌘A）在 macOS 会被原生菜单吞掉 renderer 的
        // keydown（electron#32477），主进程 native copy/cut 后要求这里合成
        // keydown，让 usePhotoKeyboard 的既有分支统一裁决。
        // 焦点在可编辑元素内时必须跳过：原生文本复制/剪切已由主进程
        // webContents.copy()/cut() 完成，合成事件若放行会把选中「文件」
        // 覆盖进剪贴板，破坏输入框内的复制语义
        const el = document.activeElement as HTMLElement | null
        const editable =
          !!el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable)
        const { key, code, metaKey, ctrlKey } = e
        if (!key || !code || editable) break
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            code,
            metaKey: !!metaKey,
            ctrlKey: !!ctrlKey,
            cancelable: true
          })
        )
        break
      }
      case 'open-tags':
        void router.push('/tags')
        break
      case 'layout-next': {
        const tabs = useLibraryTabs()
        const order: LibraryLayout[] = ['grid', 'waterfall', 'list', 'auto']
        const cur = order.indexOf(tabs.active.layout)
        tabs.active.layout = order[(cur + 1) % order.length] as LibraryLayout
        tabs.persist()
        break
      }
      case 'toggle-filter':
        ui.toggleFilterBar()
        break
      case 'toggle-sidebar':
        ui.togglePanel()
        break
      // ── 十五轮 C14：原 ⋯更多菜单入口迁移（Eagle 工具栏无 ⋯）──
      case 'map': {
        // SmartAlbumModal/地图宿主在 /photos 视图（审查 P2-23）：先切回再设置
        runInLibrary(() => useLibraryTabs().setView('map', '地图'))
        break
      }
      case 'duplicates':
        runInLibrary(() => void useDuplicateScan().openDuplicateScan())
        break
      case 'selection-mode':
        runInLibrary(() => usePhotoSelection().toggleSelectionMode())
        break
      case 'batch-rename':
        runInLibrary(() => {
          usePhotoActions().batchRenameOpen.value = true
        })
        break
      case 'convert-webp':
        runInLibrary(() =>
          usePhotoActions().handleConvertToWebP([...usePhotoSelection().selectedIds.value])
        )
        break
      case 'export-selected':
        runInLibrary(
          () => void usePhotoActions().exportSelected([...usePhotoSelection().selectedIds.value])
        )
        break
      case 'remove-selected':
        runInLibrary(() =>
          usePhotoActions().handleDeleteIds([...usePhotoSelection().selectedIds.value])
        )
        break
      case 'remove-all':
        runInLibrary(() => usePhotoActions().handleRemoveAll())
        break
      case 'lock':
        runInLibrary(() => usePhotoActions().handleLockAction())
        break
      case 'toggle-theme': {
        const { theme, setTheme } = useTheme()
        void setTheme(theme.value === 'dark' ? 'light' : 'dark')
        break
      }
      // ── 十五轮批6：整理菜单（对选中批量评分/标签/归组，Eagle organize.* 语义）──
      case 'organize-folder-add':
        runInLibrary(() => usePhotoActions().openFolderModal())
        break
      case 'organize-tag-copy':
        runInLibrary(() => {
          const ids = [...usePhotoSelection().selectedIds.value]
          const first = usePhotoData().allPhotos.value.find((p) => ids.includes(p.id))
          if (!first || first.tags.length === 0) {
            useToast().warning('选中素材没有标签')
            return
          }
          void window.api.photos
            .copyText(first.tags.join(', '))
            .then(() => useToast().success('已复制标签'))
            .catch((err: unknown) =>
              useToast().error('复制失败', { description: (err as Error).message })
            )
        })
        break
      case 'organize-tag-clear':
        runInLibrary(() => {
          void (async () => {
            const data = usePhotoData()
            const ids = [...usePhotoSelection().selectedIds.value]
            const targets = data.allPhotos.value.filter((p) => ids.includes(p.id))
            if (targets.length === 0) {
              useToast().warning('请先选中素材')
              return
            }
            // 每标签一次批量 IPC（审查 P3-39）：旧实现逐张逐标签 N×M 次调用
            // 且成功 toast 先于实际完成弹出
            const allTags = new Set<string>()
            for (const p of targets) for (const t of p.tags) allTags.add(t)
            try {
              for (const tag of allTags) {
                await window.api.photos.removeTagFromMultiple(ids, tag)
              }
              await usePhotoData().loadPhotos()
              useToast().success(`已清除 ${targets.length} 项的全部标签`)
            } catch (err) {
              useToast().error('清除标签失败', { description: (err as Error).message })
            }
          })()
        })
        break
      default:
        // organize-rating-N / organize-tag-add / organize-tag-paste 需要输入或参数化
        if (action.startsWith('organize-rating-')) {
          const rating = Number(action.slice(-1))
          runInLibrary(() => {
            const ids = [...usePhotoSelection().selectedIds.value]
            if (ids.length === 0) {
              useToast().warning('请先选中素材')
              return
            }
            // 批量 API 一次完成（审查 P3-39）：逐张 N 次 IPC 换成 1 次
            void usePhotoActions()
              .handleBatchUpdate(ids, { rating })
              .then(() => useToast().success(`已为 ${ids.length} 项设置 ${rating} 星`))
              .catch((err: unknown) =>
                useToast().error('批量设置评分失败', { description: (err as Error).message })
              )
          })
        } else if (action === 'organize-tag-add' || action === 'organize-tag-paste') {
          runInLibrary(() => {
            const ids = [...usePhotoSelection().selectedIds.value]
            if (ids.length === 0) {
              useToast().warning('请先选中素材')
              return
            }
            const applyTags = async (raw: string): Promise<void> => {
              const tags = raw
                .split(/[\s,，、]+/)
                .map((t) => t.trim())
                .filter(Boolean)
              if (tags.length === 0) return
              for (const tag of tags) await usePhotoActions().addTagToMany(ids, tag)
              useToast().success(`已为 ${ids.length} 项添加 ${tags.length} 个标签`)
            }
            if (action === 'organize-tag-add') {
              useDialogs().requestPrompt({
                title: '添加标签',
                label: '标签名称（空格/逗号分隔多个）',
                initialValue: '',
                confirmLabel: '添加',
                onSubmit: (v) => applyTags(v)
              })
            } else {
              void window.api.photos
                .getClipboardText()
                .then((raw) => applyTags(raw))
                .catch((err: unknown) =>
                  useToast().error('读取剪贴板失败', { description: (err as Error).message })
                )
            }
          })
        }
        break
    }
  })

  // K-05：文件关联「用 Leaf 打开」——热启动 push，冷启动 take 一次
  const handleOpenFiles = async (paths: string[]): Promise<void> => {
    if (!Array.isArray(paths) || paths.length === 0) return
    await router.push('/photos')
    await nextTick()
    await usePhotoImport().importPaths(paths)
  }
  uninstallOpenFiles = window.api.onAppOpenFiles((paths) => void handleOpenFiles(paths))
  void window.api.takeAppOpenFiles().then((paths) => handleOpenFiles(paths))

  // Trackpad 双指水平 swipe → 视图历史前进/后退
  // （代码审查 P1：旧实现走 window.history（路由），与工具栏 ‹ › 的
  //   libraryTabs 视图历史语义不一致——photos 内横滑会跳出路由）
  const tabs = useLibraryTabs()
  uninstallTrackpad = installTrackpadSwipe(
    window,
    () => {
      if (route.name === 'photos') tabs.back()
    },
    () => {
      if (route.name === 'photos') tabs.forward()
    }
  )
})
onBeforeUnmount(() => {
  unbindScreenshotImported?.()
  unbindScreenshotImported = null
  unbindExtensionImported?.()
  unbindExtensionImported = null
  uninstallMiniBrowserImported?.()
  uninstallMiniBrowserImported = null
  uninstallAppMenu?.()
  uninstallAppMenu = null
  uninstallMenuAction?.()
  uninstallMenuAction = null
  uninstallOpenFiles?.()
  uninstallOpenFiles = null
  uninstallFrondNavigate?.()
  uninstallFrondNavigate = null
  uninstallTrackpad?.()
  uninstallTrackpad = null
})
</script>

<template>
  <NConfigProvider
    :theme="naiveTheme"
    :theme-overrides="naiveThemeOverrides"
    :locale="naiveLocale"
    :date-locale="naiveDateLocale"
  >
    <NMessageProvider>
      <NaiveFeedbackBridge>
        <!-- G-04：路由切换读屏播报（视觉隐藏，不打断当前焦点） -->
        <div class="sr-only" aria-live="polite" aria-atomic="true">{{ routeAnnouncement }}</div>

        <!-- 沉浸式路由：直接渲染（无壳子） -->
        <div v-if="!showShell" class="App-router h-screen overflow-auto">
          <RouteLoading v-if="routeLoadingState" :variant="routeLoadingState.variant" :delay="0" />
          <router-view v-else />
        </div>

        <!-- 普通路由：AppShell 包裹（顶栏 + 侧边栏） -->
        <AppShell v-else>
          <RouteLoading v-if="routeLoadingState" :variant="routeLoadingState.variant" :delay="0" />
          <router-view v-else />
        </AppShell>

        <!-- A-03：首启向导（只在 photos 路由、未完成时出现；跳过也记完成） -->
        <OnboardingWizard
          v-if="onboardingOpen && String(route.name || '') !== 'miniBrowser'"
          @finish="finishOnboarding"
          @create-smart="onboardingCreateSmart"
          @open-ai="onboardingOpenAi"
          @open-extension="onboardingOpenExtension"
        />

        <!-- 全局危险操作二次确认（所有路由共享，替代原生 confirm；D-034 改用 Naive NModal） -->
        <NModal
          :show="pendingConfirm !== null"
          preset="card"
          :title="pendingConfirm?.title"
          :bordered="false"
          :mask-closable="true"
          :style="{ width: '420px' }"
          @update:show="
            (v: boolean) => {
              if (!v) cancelConfirm()
            }
          "
        >
          <p class="whitespace-pre-line text-sm leading-relaxed">
            {{ pendingConfirm?.body }}
          </p>
          <NCheckbox
            v-if="pendingConfirm?.checkbox"
            v-model:checked="confirmChecked"
            :label="pendingConfirm.checkbox.label"
            class="mt-3"
          />
          <template #footer>
            <NSpace justify="end">
              <NButton :disabled="confirming" @click="cancelConfirm">取消</NButton>
              <NButton type="error" :loading="confirming" @click="runConfirmed">
                {{ pendingConfirm?.confirmLabel }}
              </NButton>
            </NSpace>
          </template>
        </NModal>

        <!-- 全局输入弹窗（重命名等） -->
        <GlobalPromptModal />
      </NaiveFeedbackBridge>
    </NMessageProvider>
  </NConfigProvider>
</template>
