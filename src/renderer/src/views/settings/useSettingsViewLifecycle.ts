/**
 * SettingsView 生命周期初始化：挂载时并行/顺序加载设置数据、订阅更新事件、卸载时清理；以及初始数据串行加载。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { onBeforeUnmount, onMounted } from 'vue'
import type { UpdateEvent } from '@renderer/types/update'

type AnyRef = { value: any }
type Loader = () => any

export interface SettingsViewLifecycleDeps {
  loadVectorStatus: Loader
  loadDescPolicy: Loader
  loadTagPolicy: Loader
  loadUpdateChannel: Loader
  loadGlobalShortcuts: Loader
  loadAppShortcuts: Loader
  loadPerfStats: Loader
  loadFfmpegInfo: Loader
  loadExiftoolCapabilities?: Loader
  setUpdateUnsubscriber: (fn: () => void) => void
  updateStatus: AnyRef
  updateError: AnyRef
  updateVersion: AnyRef
  updateProgress: AnyRef
  attachSettingsEsc: () => void
  loadClipConfig: Loader
  loadWatchedFolders: Loader
  loadClipboardWatch: Loader
  loadMetadataKeywordsAsTags: Loader
  loadOcrStatus: Loader
  loadDocTextStatus: Loader
  loadBackupConfig: Loader
  loadSnapshotEstimate: Loader
  loadScreenshotSettings: Loader
  loadCrashSettings: Loader
  loadPlugins: Loader
  loadAiConfig: Loader
  appVersion: AnyRef
  systemInfo: AnyRef
  telemetryMode: AnyRef
  stopVectorTimer: () => void
  detachSettingsEsc: () => void
  disposeUpdateSubscriber: () => void
}

export function useSettingsViewLifecycle(deps: SettingsViewLifecycleDeps): {
  loadInitialData: () => Promise<void>
} {
  const {
    loadVectorStatus,
    loadDescPolicy,
    loadTagPolicy,
    loadUpdateChannel,
    loadGlobalShortcuts,
    loadAppShortcuts,
    loadPerfStats,
    loadFfmpegInfo,
    loadExiftoolCapabilities,
    setUpdateUnsubscriber,
    updateStatus,
    updateError,
    updateVersion,
    updateProgress,
    attachSettingsEsc,
    stopVectorTimer,
    detachSettingsEsc,
    disposeUpdateSubscriber,
    loadClipConfig,
    loadWatchedFolders,
    loadClipboardWatch,
    loadMetadataKeywordsAsTags,
    loadOcrStatus,
    loadDocTextStatus,
    loadBackupConfig,
    loadSnapshotEstimate,
    loadScreenshotSettings,
    loadCrashSettings,
    loadPlugins,
    loadAiConfig,
    appVersion,
    systemInfo,
    telemetryMode
  } = deps
  onMounted(() => {
    void loadVectorStatus()
    void loadDescPolicy()
    void loadTagPolicy()
    void loadUpdateChannel()
    void loadGlobalShortcuts()
    void loadAppShortcuts()
    void loadPerfStats()
    void loadFfmpegInfo()
    void loadExiftoolCapabilities?.()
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
    void loadMetadataKeywordsAsTags()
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

  return { loadInitialData }
}
