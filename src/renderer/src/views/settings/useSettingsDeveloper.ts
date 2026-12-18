import { ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import { isEscTop, popEscScope, pushEscScope } from '@renderer/utils/escStack'
import type { UpdateStatus } from '../../types/update'
import type { SystemInfo } from '../../types/system'
import type { TelemetryMode } from '../../types/log'
import type { LogPreview } from '@shared/types'
import type { MediaToolsCapabilities } from '@shared/mediaTools'

export function useSettingsDeveloper(ctx: SettingsCtx): SettingsCtx {
  const { goBack } = ctx

  const appVersion = ref('—')
  const systemInfo = ref<SystemInfo | null>(null)

  // H-11：本地性能面板（点刷新才采样，不常驻轮询）
  interface PerfStatsView {
    generatedAt: number
    rssBytes: number
    heapUsedBytes: number
    heapTotalBytes: number
    externalBytes: number
    cpuPercent: number
    dbBytes: number
    walBytes: number
    photoCount: number
  }
  const perfStats = ref<PerfStatsView | null>(null)
  const perfLoading = ref(false)

  // F-08：FFmpeg 能力（首次进设置页探测一次，可手动重探）
  interface FfmpegInfoView {
    path: string
    version: string | null
    av1Decode: boolean
    av1Encode: boolean
    hdrTonemap: boolean
    error?: string
  }
  const ffmpegInfo = ref<FfmpegInfoView | null>(null)
  async function loadFfmpegInfo(): Promise<void> {
    try {
      ffmpegInfo.value = await window.api.system.ffmpegInfo()
    } catch {
      ffmpegInfo.value = null
    }
  }

  // ── 媒体工具：可选 ExifTool（设置指定路径 / 浏览 / 保存并探测） ──
  const exiftoolCapabilities = ref<MediaToolsCapabilities | null>(null)
  const exiftoolPathInput = ref('')
  const exiftoolBusy = ref<'probe' | 'save' | 'pick' | null>(null)

  function applyExiftoolCapabilities(info: MediaToolsCapabilities): void {
    exiftoolCapabilities.value = info
    exiftoolPathInput.value = info.configuredExiftoolPath
  }

  async function loadExiftoolCapabilities(): Promise<void> {
    try {
      applyExiftoolCapabilities(await window.api.mediaTools.capabilities())
    } catch {
      exiftoolCapabilities.value = null
    }
  }

  async function onPickExiftool(): Promise<void> {
    if (exiftoolBusy.value) return
    exiftoolBusy.value = 'pick'
    try {
      const picked = await window.api.mediaTools.pickExiftool()
      if (picked) exiftoolPathInput.value = picked
    } catch (e) {
      useToast().error('选择 ExifTool 失败', { description: (e as Error).message })
    } finally {
      exiftoolBusy.value = null
    }
  }

  async function saveExiftoolPath(rawPath: string): Promise<void> {
    if (exiftoolBusy.value) return
    exiftoolBusy.value = 'save'
    try {
      const info = await window.api.mediaTools.setExiftoolPath(rawPath)
      applyExiftoolCapabilities(info)
      if (info.exiftoolAvailable) {
        useToast().success('已检测到 ExifTool', { description: info.exiftoolPath ?? undefined })
      } else {
        useToast().warning('未检测到可用的 ExifTool', {
          description: info.configuredExiftoolPath
            ? '请确认路径指向 exiftool 可执行文件；当前图片清理将回退 Sharp 重编码。'
            : '路径留空时按环境变量 / 资源目录 / 系统 PATH 自动探测；当前将回退 Sharp 重编码。'
        })
      }
    } catch (e) {
      useToast().error('保存 ExifTool 路径失败', { description: (e as Error).message })
    } finally {
      exiftoolBusy.value = null
    }
  }

  async function onSaveExiftoolPath(): Promise<void> {
    await saveExiftoolPath(exiftoolPathInput.value)
  }

  async function onResetExiftoolPath(): Promise<void> {
    exiftoolPathInput.value = ''
    await saveExiftoolPath('')
  }

  async function onProbeExiftool(): Promise<void> {
    if (exiftoolBusy.value) return
    exiftoolBusy.value = 'probe'
    try {
      const info = await window.api.mediaTools.probeExiftool()
      applyExiftoolCapabilities(info)
      if (info.exiftoolAvailable) {
        useToast().success('ExifTool 可用', { description: info.exiftoolPath ?? undefined })
      } else {
        useToast().warning('未检测到可用的 ExifTool')
      }
    } catch (e) {
      useToast().error('探测 ExifTool 失败', { description: (e as Error).message })
    } finally {
      exiftoolBusy.value = null
    }
  }

  function formatBytes(n: number): string {
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
    return `${(n / 1024).toFixed(0)} KB`
  }

  async function loadPerfStats(): Promise<void> {
    perfLoading.value = true
    try {
      perfStats.value = await window.api.system.getPerfStats()
    } catch (e) {
      useToast().error('读取性能数据失败', { description: (e as Error).message })
    } finally {
      perfLoading.value = false
    }
  }

  const onOpenDataDir = (): void => {
    if (systemInfo.value?.userDataPath) {
      void window.api.system.openPath(systemInfo.value.userDataPath)
    }
  }

  const telemetryMode = ref<TelemetryMode>('local')

  const telemetryOptions: Array<{ id: TelemetryMode; label: string; description: string }> = [
    { id: 'local', label: '本地', description: '错误日志保存到本机 SQLite，重启可清。' },
    { id: 'off', label: '关闭', description: '只保留内存 ring buffer，重启即清零。' },
    { id: 'remote', label: '远程（1.0 暂未启用）', description: '当前等同本地。' }
  ]

  const onSelectTelemetry = async (id: TelemetryMode): Promise<void> => {
    const prev = telemetryMode.value
    telemetryMode.value = id
    try {
      telemetryMode.value = await window.api.log.setMode(id)
    } catch (e) {
      console.warn('[SettingsView] setMode failed:', e)
      telemetryMode.value = prev
    }
  }

  // I-13：导出前先看计数 + 最近几条脱敏样本，再决定是否只导错误
  const logPreviewOpen = ref(false)
  const logPreview = ref<LogPreview | null>(null)
  const logOnlyErrors = ref(false)

  const onOpenLogPreview = async (): Promise<void> => {
    try {
      logPreview.value = await window.api.log.preview()
      logOnlyErrors.value = false
      logPreviewOpen.value = true
    } catch (e) {
      useToast().error('读取日志失败', { description: (e as Error).message })
    }
  }

  const onExportLogs = async (): Promise<void> => {
    try {
      await window.api.log.export({ onlyErrors: logOnlyErrors.value })
      logPreviewOpen.value = false
    } catch (e) {
      useToast().error('导出日志失败', { description: (e as Error).message })
    }
  }

  const onExportDiagnostics = async (): Promise<void> => {
    try {
      await window.api.log.exportDiagnostics()
    } catch (e) {
      useToast().error('诊断包导出失败', { description: (e as Error).message })
    }
  }

  // I-14：本地崩溃报告（默认关，只写 userData/crashes，不上传）
  const crashReporting = ref(false)
  const crashCount = ref(0)

  async function loadCrashSettings(): Promise<void> {
    try {
      crashReporting.value = await window.api.log.getCrashReporting()
      crashCount.value = (await window.api.log.listCrashes()).length
    } catch {
      // ignore
    }
  }

  async function onToggleCrashReporting(enabled: boolean): Promise<void> {
    try {
      crashReporting.value = await window.api.log.setCrashReporting(enabled)
      useToast().success(enabled ? '已开启本地崩溃报告' : '已关闭本地崩溃报告')
    } catch (e) {
      useToast().error('保存失败', { description: (e as Error).message })
    }
  }

  async function onOpenCrashDir(): Promise<void> {
    try {
      await window.api.log.openCrashDir()
    } catch (e) {
      useToast().error('打开崩溃目录失败', { description: (e as Error).message })
    }
  }

  // ── 自动更新 ──

  const updateStatus = ref<UpdateStatus>('idle')
  const updateVersion = ref<string>('')
  const updateProgress = ref<number>(0)
  const updateError = ref<string>('')
  const updateChannel = ref<'stable' | 'beta'>('stable')

  async function loadUpdateChannel(): Promise<void> {
    try {
      updateChannel.value = await window.api.update.getChannel()
    } catch {
      updateChannel.value = 'stable'
    }
  }

  async function onSetUpdateChannel(): Promise<void> {
    const r = await window.api.update.setChannel(updateChannel.value)
    if (r.ok)
      useToast().success(`已切换到${updateChannel.value === 'beta' ? '测试版' : '稳定版'}通道`)
    else useToast().error('切换失败', { description: r.error })
  }

  let unsubscribe: (() => void) | null = null

  /** Eagle 偏好窗口同款：Esc 关闭（层级裁决，审查 P2-34）：
   *  命令面板/模态叠加时 Esc 先关它们，不穿透到设置页 */
  let escScope: symbol | null = null
  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && escScope && isEscTop(escScope)) goBack()
  }

  const onCheckUpdate = async (): Promise<void> => {
    await window.api.update.check()
  }

  const onDownload = async (): Promise<void> => {
    await window.api.update.download()
  }

  const onInstall = (): void => {
    window.api.update.install()
  }

  const statusText = (s: UpdateStatus): string => {
    switch (s) {
      case 'idle':
        return '未检查'
      case 'checking':
        return '检查中…'
      case 'available':
        return `有可用更新 v${updateVersion.value}`
      case 'not-available':
        return '已是最新版本'
      case 'downloading':
        return `下载中 ${updateProgress.value}%`
      case 'downloaded':
        return `已下载 v${updateVersion.value}，点击重启安装`
      case 'error':
        return `错误：${updateError.value}`
      default:
        return s
    }
  }

  const canCheck = (): boolean =>
    updateStatus.value === 'idle' ||
    updateStatus.value === 'not-available' ||
    updateStatus.value === 'error'
  const canDownload = (): boolean => updateStatus.value === 'available'
  const canInstall = (): boolean => updateStatus.value === 'downloaded'

  /** K-07：更新失败/下载卡住时的兜底，不把用户困在自动更新里 */
  function openUpdateDownload(): void {
    void window.api.system.openExternal(
      'https://github.com/zhangzhengyang27/leaf-library/releases/latest'
    )
  }
  function setUpdateUnsubscriber(fn: (() => void) | null): void {
    unsubscribe = fn
  }
  function disposeUpdateSubscriber(): void {
    unsubscribe?.()
    unsubscribe = null
  }
  function attachSettingsEsc(): void {
    window.addEventListener('keydown', onKeydown)
    escScope = pushEscScope()
  }
  function detachSettingsEsc(): void {
    window.removeEventListener('keydown', onKeydown)
    if (escScope) {
      popEscScope(escScope)
      escScope = null
    }
  }

  return {
    setUpdateUnsubscriber,
    disposeUpdateSubscriber,
    attachSettingsEsc,
    detachSettingsEsc,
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
  }
}
