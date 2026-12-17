<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { currentLocale, setLocale, type LocaleCode } from '@renderer/i18n'
import AppIcon from '@components/AppIcon.vue'
import UButton from '@components/ui/UButton.vue'
import UModal from '@components/ui/UModal.vue'
import { useToast } from '@composables/useToast'
import { useTheme } from '../composables/useTheme'
import { usePhotoActions } from './photos/composables/usePhotoActions'
import type { UpdateEvent } from '../types/update'
import { useSettingsNav } from './settings/useSettingsNav'
import { useSettingsPreferences } from './settings/useSettingsPreferences'
import { useSettingsStorage } from './settings/useSettingsStorage'
import { useSettingsMigration } from './settings/useSettingsMigration'
import { useSettingsSearchIndex } from './settings/useSettingsSearchIndex'
import { useSettingsBackup } from './settings/useSettingsBackup'
import { useSettingsIntegrations } from './settings/useSettingsIntegrations'
import { useSettingsAi } from './settings/useSettingsAi'
import { useSettingsPluginsClip } from './settings/useSettingsPluginsClip'
import { useSettingsDeveloper } from './settings/useSettingsDeveloper'
import SettingsGeneralTab from './settings/SettingsGeneralTab.vue'
import SettingsSidebarTab from './settings/SettingsSidebarTab.vue'
import SettingsControlTab from './settings/SettingsControlTab.vue'
import SettingsShortcutsTab from './settings/SettingsShortcutsTab.vue'
import SettingsScreenshotTab from './settings/SettingsScreenshotTab.vue'
import SettingsNotificationTab from './settings/SettingsNotificationTab.vue'
import SettingsPrivacyTab from './settings/SettingsPrivacyTab.vue'
import SettingsAutoImportTab from './settings/SettingsAutoImportTab.vue'
import SettingsAiTab from './settings/SettingsAiTab.vue'
import SettingsPluginsTab from './settings/SettingsPluginsTab.vue'
import SettingsClipTab from './settings/SettingsClipTab.vue'
import SettingsDeveloperTab from './settings/SettingsDeveloperTab.vue'

/**
 * 二十八轮：偏好设置一比一复刻 Eagle（窗口卡 840×650：左侧导航 + 右侧卡片 +
 * 底部「保存设置 / 应用」）。页签与 Eagle 同序；无对应能力的页签（截图 /
 * AI 模型套件 / Eagle MCP / 预览设置）不做假开关，直接缺席——与本会话
 * 「标注」范围的处理一致。Leaf 增值页签：插件 / 剪藏。
 */

const { theme, setTheme, initTheme } = useTheme()
initTheme()

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const locale = computed<LocaleCode>({
  get: () => currentLocale(),
  set: (v) => setLocale(v)
})
const actions = usePhotoActions()

/** 返回素材库主界面 */
const goBack = (): void => {
  router.push('/photos').catch(() => {
    /* ignore */
  })
}

const useSettingsNavState = useSettingsNav({ route })
const {
  NAV,
  NAV_GROUPS,
  NAV_META,
  requestedTab,
  activeTab,
  searchAliasOn,
  toggleSearchAlias,
  searchAnalyticsOn,
  searchAnalyticsStats,
  toggleSearchAnalytics,
  resetSearchAnalytics,
  activeNav,
  navQuery,
  filteredNav,
  navSections,
  RECENT_TABS_KEY,
  loadRecentTabs,
  recentTabs,
  recentNav,
  gotoTab,
  gotoAnchor
} = useSettingsNavState

const useSettingsPreferencesState = useSettingsPreferences({
  theme,
  setTheme,
  actions,
  router,
  locale
})
const {
  themeSwatches,
  onSelectTheme,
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
} = useSettingsPreferencesState

const useSettingsStorageState = useSettingsStorage({})
const {
  watchedFolders,
  watchedEnabled,
  importPolicy,
  trashRetentionDays,
  setImportPolicy,
  setTrashRetention,
  loadWatchedEnabled,
  loadWatchedFolders,
  addWatchedFolder,
  removeWatchedFolder,
  toggleWatchedEnabled,
  storageMsg,
  scanningMissing,
  migrating,
  missingTotal,
  onScanMissing,
  onRelinkMissingFromFolder,
  onMoveMissingToTrash,
  onMigrate,
  onRepairMovedLibrary,
  onMigrateConfirm
} = useSettingsStorageState

const useSettingsMigrationState = useSettingsMigration({})
const {
  migrationTarget,
  migrationName,
  migrationBusy,
  migrationMsg,
  migrationProgress,
  migratedLibraryId,
  offMigrationProgress,
  pickMigrationTarget,
  migrationPercent,
  runMigration,
  switchToMigrated
} = useSettingsMigrationState

const useSettingsSearchIndexState = useSettingsSearchIndex({})
const {
  ocrStatus,
  ocrBusy,
  OCR_LANGUAGE_OPTIONS,
  toggleOcrLanguage,
  changeOcrMinConfidence,
  loadOcrStatus,
  toggleOcr,
  runOcrAll,
  docTextStatus,
  docTextBusy,
  loadDocTextStatus,
  toggleDocText,
  runDocTextAll,
  vecStatus,
  vecBusy,
  vecQuietTicks,
  vecMb,
  loadVectorStatus,
  watchVectorProgress,
  downloadVectorModel,
  startIndex,
  cancelIndex,
  clearVectors,
  removeVectorModel
} = useSettingsSearchIndexState

const useSettingsBackupState = useSettingsBackup({})
const {
  backupCfg,
  backupKeep,
  backupRunning,
  backupMsg,
  loadBackupConfig,
  saveBackupConfig,
  setBackupEnabled,
  setBackupInterval,
  setBackupKeep,
  onBackupNow,
  onOpenBackupDir,
  dbBusy,
  dbMsg,
  snapshotEstimate,
  loadSnapshotEstimate,
  onCreateSnapshot,
  onRestoreSnapshot,
  onExportDb,
  onImportDb,
  onFactoryReset,
  metadataBusy,
  metadataMsg,
  onExportMetadata,
  onImportMetadata
} = useSettingsBackupState

const useSettingsIntegrationsState = useSettingsIntegrations({})
const {
  eagleBusy,
  eagleMsg,
  eagleConflict,
  eagleIncludeOriginals,
  onImportEagle,
  onExportEagle,
  screenshotSettings,
  loadScreenshotSettings,
  patchScreenshot,
  onPickScreenshotDir,
  clipboardWatchEnabled,
  clipboardWatchPaused,
  clipboardExcludedApps,
  clipboardExcludedBusy,
  loadClipboardWatch,
  saveClipboardExcludedApps,
  toggleClipboardWatch,
  toggleClipboardPaused
} = useSettingsIntegrationsState

const useSettingsAiState = useSettingsAi({})
const {
  aiCfg,
  aiKeyInput,
  aiBusy,
  aiTest,
  visionModelInput,
  visionEndpointInput,
  visionEnabledInput,
  autoVisionInput,
  visionBusy,
  visionTest,
  descPolicy,
  descPolicyBusy,
  tagBlacklistText,
  tagSynonymsText,
  tagMinConfidence,
  tagMaxPerPhoto,
  tagPolicyBusy,
  aiUsage,
  priceIn,
  priceOut,
  aiBudget,
  aiLocalOnly,
  localModels,
  probingLocalModels,
  probedLocalModels,
  pullingLocalModel,
  textProvider,
  localTextModel,
  textFallback,
  textEndpointInput,
  textModelInput,
  textPriceIn,
  textPriceOut,
  textProviderBusy,
  usageBusy,
  loadDescPolicy,
  onSaveDescPolicy,
  loadTagPolicy,
  onSaveTagPolicy,
  loadAiConfig,
  loadAiUsage,
  onSaveAiPricing,
  onSaveAiBudget,
  onToggleLocalOnly,
  onProbeLocalModels,
  onPullLocalModel,
  onUseLocalText,
  onSelectTextProvider,
  onSaveTextProvider,
  onUseDeepSeekText,
  onToggleTextFallback,
  onClearAiUsage,
  onSaveAiKey,
  onTestAi,
  onClearAiKey,
  onSaveVision,
  onTestVision
} = useSettingsAiState

const useSettingsPluginsClipState = useSettingsPluginsClip({})
const {
  plugins,
  loadPlugins,
  clipRunning,
  clipPort,
  clipToken,
  clipShowToken,
  clipRegenerating,
  clipAudit,
  clipRecentEvents,
  clipTokens,
  clipTokenName,
  clipTokenScopes,
  clipTokenDays,
  clipCreating,
  clipNewToken,
  clipScopeOptions,
  toggleClipScope,
  loadClipTokens,
  onCreateClipToken,
  onRevokeClipToken,
  clipTokenMasked,
  clipServiceUrl,
  loadClipConfig,
  onRegenerateClipToken,
  copyClipField
} = useSettingsPluginsClipState

const useSettingsDeveloperState = useSettingsDeveloper({ goBack })
const {
  appVersion,
  systemInfo,
  perfStats,
  perfLoading,
  ffmpegInfo,
  loadFfmpegInfo,
  formatBytes,
  loadPerfStats,
  onOpenDataDir,
  telemetryMode,
  telemetryOptions,
  onSelectTelemetry,
  logPreviewOpen,
  logPreview,
  logOnlyErrors,
  onOpenLogPreview,
  onExportLogs,
  onExportDiagnostics,
  crashReporting,
  crashCount,
  loadCrashSettings,
  onToggleCrashReporting,
  onOpenCrashDir,
  updateStatus,
  updateVersion,
  updateProgress,
  updateError,
  updateChannel,
  loadUpdateChannel,
  onSetUpdateChannel,
  onKeydown,
  onCheckUpdate,
  onDownload,
  onInstall,
  statusText,
  canCheck,
  canDownload,
  canInstall,
  openUpdateDownload
} = useSettingsDeveloperState
const { stopVectorTimer } = useSettingsSearchIndexState
const { setUpdateUnsubscriber, disposeUpdateSubscriber, attachSettingsEsc, detachSettingsEsc } =
  useSettingsDeveloperState

// ── 底部操作条（Eagle「保存设置 / 应用」；Leaf 即改即存）──

function onSaveSettings(): void {
  useToast().success('设置已保存', { description: 'Leaf 的设置为即改即存' })
}

onMounted(() => {
  void loadVectorStatus()
  void loadDescPolicy()
  void loadTagPolicy()
  void loadUpdateChannel()
  void loadGlobalShortcuts()
  void loadAppShortcuts()
  void loadPerfStats()
  void loadFfmpegInfo()
  // 订阅必须在任何 await 之前同步注册：若组件在 IPC 期间被卸载，
  // onBeforeUnmount 先执行时这些句柄仍是 null，会造成监听器泄漏
  setUpdateUnsubscriber(
    window.api.update.onEvent((e: UpdateEvent) => {
      updateStatus.value = e.status
      updateError.value = e.error ?? ''
      if (e.version) updateVersion.value = e.version
      if (e.progress) updateProgress.value = Math.round(e.progress.percent)
    })
  )
  window.api.update
    .getStatus()
    .then((s) => (updateStatus.value = s))
    .catch(() => {
      /* ignore */
    })
  // 设置页入 Esc 栈（审查 P2-34）：叠加的模态/命令面板在其上层，Esc 先关它们
  attachSettingsEsc()

  void loadInitialData()
})

async function loadInitialData(): Promise<void> {
  await loadClipConfig()
  await loadWatchedFolders()
  void loadClipboardWatch()
  void loadOcrStatus()
  void loadDocTextStatus()
  void loadBackupConfig()
  void loadSnapshotEstimate()
  void loadScreenshotSettings()
  void loadCrashSettings()
  try {
    appVersion.value = await window.api.update.getCurrentVersion()
  } catch {
    /* ignore */
  }
  try {
    systemInfo.value = await window.api.system.info()
  } catch {
    /* ignore */
  }
  await loadPlugins()
  await loadAiConfig()
  try {
    telemetryMode.value = await window.api.log.getMode()
  } catch {
    /* ignore */
  }
}

onBeforeUnmount(() => {
  stopVectorTimer()
  detachSettingsEsc()
  disposeUpdateSubscriber()
})

const ctx = reactive({
  theme,
  setTheme,
  initTheme,
  t,
  NAV,
  NAV_GROUPS,
  NAV_META,
  requestedTab,
  activeTab,
  searchAliasOn,
  toggleSearchAlias,
  searchAnalyticsOn,
  searchAnalyticsStats,
  toggleSearchAnalytics,
  resetSearchAnalytics,
  activeNav,
  navQuery,
  filteredNav,
  navSections,
  RECENT_TABS_KEY,
  loadRecentTabs,
  recentTabs,
  recentNav,
  gotoTab,
  gotoAnchor,
  themeSwatches,
  onSelectTheme,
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
  goPrivacySettings,
  watchedFolders,
  watchedEnabled,
  importPolicy,
  trashRetentionDays,
  setImportPolicy,
  setTrashRetention,
  loadWatchedEnabled,
  loadWatchedFolders,
  addWatchedFolder,
  removeWatchedFolder,
  toggleWatchedEnabled,
  storageMsg,
  scanningMissing,
  migrating,
  missingTotal,
  onScanMissing,
  onRelinkMissingFromFolder,
  onMoveMissingToTrash,
  onMigrate,
  onRepairMovedLibrary,
  onMigrateConfirm,
  migrationTarget,
  migrationName,
  migrationBusy,
  migrationMsg,
  migrationProgress,
  migratedLibraryId,
  offMigrationProgress,
  pickMigrationTarget,
  migrationPercent,
  runMigration,
  switchToMigrated,
  ocrStatus,
  ocrBusy,
  OCR_LANGUAGE_OPTIONS,
  toggleOcrLanguage,
  changeOcrMinConfidence,
  loadOcrStatus,
  toggleOcr,
  runOcrAll,
  docTextStatus,
  docTextBusy,
  loadDocTextStatus,
  toggleDocText,
  runDocTextAll,
  vecStatus,
  vecBusy,
  vecQuietTicks,
  vecMb,
  loadVectorStatus,
  watchVectorProgress,
  downloadVectorModel,
  startIndex,
  cancelIndex,
  clearVectors,
  removeVectorModel,
  backupCfg,
  backupKeep,
  backupRunning,
  backupMsg,
  loadBackupConfig,
  saveBackupConfig,
  setBackupEnabled,
  setBackupInterval,
  setBackupKeep,
  onBackupNow,
  onOpenBackupDir,
  dbBusy,
  dbMsg,
  snapshotEstimate,
  loadSnapshotEstimate,
  onCreateSnapshot,
  onRestoreSnapshot,
  onExportDb,
  onImportDb,
  onFactoryReset,
  metadataBusy,
  metadataMsg,
  onExportMetadata,
  onImportMetadata,
  eagleBusy,
  eagleMsg,
  eagleConflict,
  eagleIncludeOriginals,
  onImportEagle,
  onExportEagle,
  screenshotSettings,
  loadScreenshotSettings,
  patchScreenshot,
  onPickScreenshotDir,
  clipboardWatchEnabled,
  clipboardWatchPaused,
  clipboardExcludedApps,
  clipboardExcludedBusy,
  loadClipboardWatch,
  saveClipboardExcludedApps,
  toggleClipboardWatch,
  toggleClipboardPaused,
  aiCfg,
  aiKeyInput,
  aiBusy,
  aiTest,
  visionModelInput,
  visionEndpointInput,
  visionEnabledInput,
  autoVisionInput,
  visionBusy,
  visionTest,
  descPolicy,
  descPolicyBusy,
  tagBlacklistText,
  tagSynonymsText,
  tagMinConfidence,
  tagMaxPerPhoto,
  tagPolicyBusy,
  aiUsage,
  priceIn,
  priceOut,
  aiBudget,
  aiLocalOnly,
  localModels,
  probingLocalModels,
  probedLocalModels,
  pullingLocalModel,
  textProvider,
  localTextModel,
  textFallback,
  textEndpointInput,
  textModelInput,
  textPriceIn,
  textPriceOut,
  textProviderBusy,
  usageBusy,
  loadDescPolicy,
  onSaveDescPolicy,
  loadTagPolicy,
  onSaveTagPolicy,
  loadAiConfig,
  loadAiUsage,
  onSaveAiPricing,
  onSaveAiBudget,
  onToggleLocalOnly,
  onProbeLocalModels,
  onPullLocalModel,
  onUseLocalText,
  onSelectTextProvider,
  onSaveTextProvider,
  onUseDeepSeekText,
  onToggleTextFallback,
  onClearAiUsage,
  onSaveAiKey,
  onTestAi,
  onClearAiKey,
  onSaveVision,
  onTestVision,
  plugins,
  loadPlugins,
  clipRunning,
  clipPort,
  clipToken,
  clipShowToken,
  clipRegenerating,
  clipAudit,
  clipRecentEvents,
  clipTokens,
  clipTokenName,
  clipTokenScopes,
  clipTokenDays,
  clipCreating,
  clipNewToken,
  clipScopeOptions,
  toggleClipScope,
  loadClipTokens,
  onCreateClipToken,
  onRevokeClipToken,
  clipTokenMasked,
  clipServiceUrl,
  loadClipConfig,
  onRegenerateClipToken,
  copyClipField,
  appVersion,
  systemInfo,
  perfStats,
  perfLoading,
  ffmpegInfo,
  loadFfmpegInfo,
  formatBytes,
  loadPerfStats,
  onOpenDataDir,
  telemetryMode,
  telemetryOptions,
  onSelectTelemetry,
  logPreviewOpen,
  logPreview,
  logOnlyErrors,
  onOpenLogPreview,
  onExportLogs,
  onExportDiagnostics,
  crashReporting,
  crashCount,
  loadCrashSettings,
  onToggleCrashReporting,
  onOpenCrashDir,
  updateStatus,
  updateVersion,
  updateProgress,
  updateError,
  updateChannel,
  loadUpdateChannel,
  onSetUpdateChannel,
  onKeydown,
  onCheckUpdate,
  onDownload,
  onInstall,
  statusText,
  canCheck,
  canDownload,
  canInstall,
  openUpdateDownload,
  stopVectorTimer,
  setUpdateUnsubscriber,
  disposeUpdateSubscriber,
  attachSettingsEsc,
  detachSettingsEsc,
  route,
  router,
  locale,
  actions,
  goBack,
  onSaveSettings,
  loadInitialData
})
</script>

<template>
  <!-- Eagle 偏好设置窗口复刻：居中 840×650 卡片 + 半透明遮罩 -->
  <div class="fixed inset-0 z-40 grid place-items-center bg-black/50 p-6" @click.self="goBack">
    <div
      class="flex h-[min(650px,100%)] w-[840px] max-w-full overflow-hidden rounded-xl border border-line-default bg-surface-1 shadow-2xl"
    >
      <!-- ── 左侧导航 ── -->
      <aside class="flex w-[180px] shrink-0 flex-col bg-surface-0">
        <h1 class="px-4 pt-4 text-sm font-semibold text-fg-primary">偏好设置</h1>
        <div class="px-3 pb-2 pt-3">
          <div class="relative">
            <AppIcon
              icon="ic_search"
              :size="12"
              class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted"
            />
            <input
              v-model="navQuery"
              type="text"
              placeholder="搜索…"
              class="h-7 w-full rounded-md border border-line-subtle bg-surface-1 pl-7 pr-2 text-xs text-fg-primary placeholder:text-fg-muted focus:outline-none"
            />
          </div>
        </div>
        <nav class="app-scroll flex-1 overflow-y-auto px-2 pb-3">
          <!-- A-02：最近使用（搜索时隐藏，避免和结果抢位置） -->
          <template v-if="!navQuery.trim() && recentNav.length > 0">
            <p class="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wide text-fg-muted">
              最近使用
            </p>
            <button
              v-for="n in recentNav"
              :key="`recent-${n.id}`"
              type="button"
              class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
              :class="
                activeTab === n.id
                  ? 'bg-surface-active text-fg-primary'
                  : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
              "
              @click="gotoTab(n.id)"
            >
              <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
                n.glyph
              }}</span>
              <AppIcon
                v-else-if="n.icon"
                :icon="n.icon"
                :size="15"
                class="shrink-0 text-fg-secondary"
              />
              <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
            </button>
          </template>

          <template v-for="g in navSections" :key="g.id">
            <p class="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-fg-muted">
              {{ g.label }}
            </p>
            <button
              v-for="n in g.items"
              :key="n.id"
              type="button"
              class="flex w-full items-center gap-2 rounded-md px-2 py-[5px] text-left text-xs transition-colors duration-fast"
              :class="
                activeTab === n.id
                  ? 'bg-surface-active text-fg-primary'
                  : 'text-fg-secondary hover:bg-surface-hover hover:text-fg-primary'
              "
              @click="gotoTab(n.id)"
            >
              <span v-if="n.glyph" class="w-[15px] text-center text-[13px] leading-none">{{
                n.glyph
              }}</span>
              <AppIcon
                v-else-if="n.icon"
                :icon="n.icon"
                :size="15"
                class="shrink-0 text-fg-secondary"
              />
              <span class="min-w-0 flex-1 truncate">{{ n.label }}</span>
            </button>
          </template>
          <p v-if="filteredNav.length === 0" class="px-2 py-1 text-[11px] text-fg-muted">
            无匹配的页签
          </p>
        </nav>
      </aside>

      <!-- ── 右侧内容 ── -->
      <section class="flex min-w-0 flex-1 flex-col">
        <header class="flex items-center justify-between px-5 pb-1 pt-4">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold text-fg-primary">{{ activeNav.label }}</h2>
          </div>
          <button
            type="button"
            class="flex size-6 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
            title="关闭偏好设置"
            aria-label="关闭偏好设置"
            @click="goBack"
          >
            <AppIcon icon="ic-modal-close" :size="12" />
          </button>
        </header>

        <div class="app-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-2">
          <!-- ════════ 常用 ════════ -->
          <SettingsGeneralTab v-if="activeTab === 'general'" :ctx="ctx" />

          <!-- ════════ 左栏 ════════ -->
          <SettingsSidebarTab v-else-if="activeTab === 'sidebar'" :ctx="ctx" />

          <!-- ════════ 操控 ════════ -->
          <SettingsControlTab v-else-if="activeTab === 'control'" :ctx="ctx" />

          <!-- ════════ 快捷键 ════════ -->
          <SettingsShortcutsTab v-else-if="activeTab === 'shortcuts'" :ctx="ctx" />

          <!-- ════════ 截图 ════════ -->
          <SettingsScreenshotTab v-else-if="activeTab === 'screenshot'" :ctx="ctx" />

          <!-- ════════ 通知 ════════ -->
          <SettingsNotificationTab v-else-if="activeTab === 'notification'" :ctx="ctx" />

          <!-- ════════ 密码保护 ════════ -->
          <SettingsPrivacyTab v-else-if="activeTab === 'privacy'" :ctx="ctx" />

          <!-- ════════ 自动导入 ════════ -->
          <SettingsAutoImportTab v-else-if="activeTab === 'autoimport'" :ctx="ctx" />

          <!-- ════════ AI 搜索 ════════ -->

          <!-- ════════ AI 模型与任务（E-01：文本/视觉/嵌入同页） ════════ -->
          <SettingsAiTab v-else-if="activeTab === 'ai'" :ctx="ctx" />

          <!-- ════════ 插件（Leaf 增值） ════════ -->
          <SettingsPluginsTab v-else-if="activeTab === 'plugins'" :ctx="ctx" />

          <!-- ════════ 剪藏（Leaf 增值，Eagle 开发者 API Token 同形态） ════════ -->
          <SettingsClipTab v-else-if="activeTab === 'clip'" :ctx="ctx" />

          <!-- ════════ 开发者选项 ════════ -->
          <SettingsDeveloperTab v-else-if="activeTab === 'developer'" :ctx="ctx" />
        </div>

        <!-- 底部操作条（Eagle 同位同序） -->
        <footer class="flex items-center justify-end gap-2 border-t border-line-default px-4 py-3">
          <UButton size="sm" variant="primary" @click="onSaveSettings">保存设置</UButton>
          <UButton size="sm" variant="secondary" @click="goBack">应用</UButton>
        </footer>
      </section>
    </div>

    <!-- I-13：导出前预览。条目在写入日志时已脱敏，这里再让用户肉眼确认一次 -->
    <UModal v-model="logPreviewOpen" title="导出日志前确认" size="md">
      <div v-if="logPreview" class="space-y-3 text-xs text-fg-secondary">
        <p>
          内存中最近 <b class="text-fg-primary">{{ logPreview.total }}</b> 条：错误
          {{ logPreview.error }} · 警告 {{ logPreview.warn }} · 信息 {{ logPreview.info }}。
          导出时会自动把 home/userData 路径、URL token、Authorization/Bearer 替换为 ~ /
          &lt;userData&gt; / &lt;redacted&gt;。
        </p>
        <label class="flex items-center gap-2 rounded-md border border-line-subtle px-3 py-2">
          <input v-model="logOnlyErrors" type="checkbox" />
          <span>只导出错误（{{ logPreview.error }} 条）</span>
        </label>
        <div>
          <p class="mb-1 text-[11px] text-fg-tertiary">最近 5 条（已脱敏）</p>
          <ul class="max-h-56 space-y-1 overflow-y-auto rounded-md bg-surface-1 p-2 font-mono">
            <li v-for="(entry, i) in logPreview.sample" :key="i" class="leading-5">
              <span class="text-fg-tertiary">{{ new Date(entry.ts).toLocaleTimeString() }}</span>
              <span
                class="mx-1"
                :class="entry.level === 'error' ? 'text-danger' : 'text-fg-secondary'"
                >{{ entry.level }}</span
              >
              <span class="text-fg-tertiary">[{{ entry.scope }}]</span>
              <span class="break-all text-fg-primary">{{ entry.msg }}</span>
            </li>
          </ul>
        </div>
      </div>
      <div class="mt-4 flex justify-end gap-2">
        <UButton size="sm" variant="secondary" @click="logPreviewOpen = false">取消</UButton>
        <UButton size="sm" variant="primary" @click="onExportLogs">导出</UButton>
      </div>
    </UModal>
  </div>
</template>
