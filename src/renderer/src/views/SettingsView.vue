<script setup lang="ts">
import { NButton } from 'naive-ui'
import { computed, reactive, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { currentLocale, setLocale, type LocaleCode } from '@renderer/i18n'
import AppIcon from '@components/AppIcon.vue'
import { useToast } from '@composables/useToast'
import { useTheme } from '../composables/useTheme'
import { usePhotoActions } from './photos/composables/usePhotoActions'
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
import SettingsFrondTab from './settings/SettingsFrondTab.vue'
import SettingsMcpTab from './settings/SettingsMcpTab.vue'
import SettingsNav from './settings/SettingsNav.vue'
import SettingsLogPreviewModal from './settings/SettingsLogPreviewModal.vue'
import { useSettingsViewLifecycle } from './settings/useSettingsViewLifecycle'

/** 工具页内嵌模式：只渲染单个页签内容，不带浮层/导航/底部按钮 */
const props = withDefaults(
  defineProps<{
    embedded?: boolean
    embeddedTab?: string
  }>(),
  { embedded: false, embeddedTab: '' }
)

const TAB_COMPONENTS: Record<string, Component> = {
  general: SettingsGeneralTab,
  sidebar: SettingsSidebarTab,
  control: SettingsControlTab,
  shortcuts: SettingsShortcutsTab,
  screenshot: SettingsScreenshotTab,
  notification: SettingsNotificationTab,
  privacy: SettingsPrivacyTab,
  autoimport: SettingsAutoImportTab,
  ai: SettingsAiTab,
  mcp: SettingsMcpTab,
  plugins: SettingsPluginsTab,
  clip: SettingsClipTab,
  developer: SettingsDeveloperTab,
  frond: SettingsFrondTab
}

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
  navItemResults,
  navSections,
  RECENT_TABS_KEY,
  loadRecentTabs,
  recentTabs,
  recentNav,
  gotoTab,
  gotoAnchor,
  gotoSettingItem
} = useSettingsNavState

if (props.embedded && props.embeddedTab && TAB_COMPONENTS[props.embeddedTab]) {
  activeTab.value = props.embeddedTab
}
watch(
  () => props.embeddedTab,
  (tab) => {
    if (props.embedded && tab && TAB_COMPONENTS[tab]) activeTab.value = tab
  }
)
const activeTabComponent = computed(() => TAB_COMPONENTS[activeTab.value] ?? SettingsGeneralTab)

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
  colorProfileOptions,
  displayColorProfile,
  displayColorProfileSaving,
  displayRestartRequired,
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
  metadataKeywordsAsTags,
  loadMetadataKeywordsAsTags,
  toggleMetadataKeywordsAsTags,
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
  exiftoolCapabilities,
  exiftoolPathInput,
  exiftoolBusy,
  loadExiftoolCapabilities,
  onPickExiftool,
  onSaveExiftoolPath,
  onResetExiftoolPath,
  onProbeExiftool,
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

// prettier-ignore
const { loadInitialData } = useSettingsViewLifecycle({
  loadVectorStatus, loadDescPolicy, loadTagPolicy, loadUpdateChannel,
  loadGlobalShortcuts, loadAppShortcuts, loadPerfStats, loadFfmpegInfo, loadExiftoolCapabilities,
  setUpdateUnsubscriber, updateStatus, updateError, updateVersion, updateProgress,
  attachSettingsEsc: props.embedded ? () => {} : attachSettingsEsc,
  loadClipConfig, loadWatchedFolders, loadClipboardWatch, loadMetadataKeywordsAsTags,
  loadOcrStatus, loadDocTextStatus, loadBackupConfig, loadSnapshotEstimate,
  loadScreenshotSettings, loadCrashSettings, loadPlugins, loadAiConfig,
  appVersion, systemInfo, telemetryMode, stopVectorTimer,
  detachSettingsEsc: props.embedded ? () => {} : detachSettingsEsc,
  disposeUpdateSubscriber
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
  navItemResults,
  navSections,
  RECENT_TABS_KEY,
  loadRecentTabs,
  recentTabs,
  recentNav,
  gotoTab,
  gotoAnchor,
  gotoSettingItem,
  themeSwatches,
  onSelectTheme,
  colorProfileOptions,
  displayColorProfile,
  displayColorProfileSaving,
  displayRestartRequired,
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
  metadataKeywordsAsTags,
  loadMetadataKeywordsAsTags,
  toggleMetadataKeywordsAsTags,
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
  exiftoolCapabilities,
  exiftoolPathInput,
  exiftoolBusy,
  loadExiftoolCapabilities,
  onPickExiftool,
  onSaveExiftoolPath,
  onResetExiftoolPath,
  onProbeExiftool,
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
  <!-- 工具页内嵌模式：只渲染单个页签 -->
  <div v-if="embedded" class="flex h-full min-h-0 flex-col bg-surface-0">
    <div class="app-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4">
      <component :is="activeTabComponent" :ctx="ctx" />
    </div>
  </div>

  <!-- Eagle 偏好设置窗口复刻：居中 840×650 卡片 + 半透明遮罩 -->
  <div
    v-else
    class="fixed inset-0 z-40 grid place-items-center bg-black/50 p-6"
    @click.self="goBack"
  >
    <div
      class="flex h-[min(650px,100%)] w-[840px] max-w-full overflow-hidden rounded-xl border border-line-default bg-surface-1 shadow-2xl"
    >
      <!-- ── 左侧导航 ── -->
      <SettingsNav
        v-model:nav-query="navQuery"
        :recent-nav="recentNav"
        :nav-sections="navSections"
        :active-tab="activeTab"
        :filtered-nav="filteredNav"
        :item-results="navItemResults"
        @goto-tab="gotoTab"
        @goto-item="gotoSettingItem"
      />

      <!-- ── 右侧内容 ── -->
      <section class="flex min-w-0 flex-1 flex-col">
        <header class="flex items-center justify-between px-5 pb-1 pt-4">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold text-fg-primary">{{ activeNav.label }}</h2>
          </div>
          <NButton
            class="flex size-6 items-center justify-center rounded-md text-fg-secondary transition-colors duration-fast hover:bg-surface-hover hover:text-fg-primary"
            title="关闭偏好设置"
            aria-label="关闭偏好设置"
            @click="goBack"
          >
            <AppIcon icon="ic-modal-close" :size="12" />
          </NButton>
        </header>

        <div class="app-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-2">
          <component :is="activeTabComponent" :ctx="ctx" />
        </div>

        <!-- 底部操作条（Eagle 同位同序） -->
        <footer class="flex items-center justify-end gap-2 border-t border-line-default px-4 py-3">
          <NButton size="small" type="primary" @click="onSaveSettings">保存设置</NButton>
          <NButton size="small" @click="goBack">应用</NButton>
        </footer>
      </section>
    </div>
  </div>

  <SettingsLogPreviewModal
    v-model="logPreviewOpen"
    v-model:log-only-errors="logOnlyErrors"
    :log-preview="logPreview"
    @export="onExportLogs"
  />
</template>
