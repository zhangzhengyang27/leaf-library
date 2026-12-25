import type { ScreenshotSettings } from '@shared/ipc-contract'
import type { SettingsCtx } from './settingsCtx'
import { ref } from 'vue'
import { useToast } from '@composables/useToast'

export function useSettingsIntegrations(_ctx: SettingsCtx): SettingsCtx {
  // ── M-01 / M-02：Eagle 库导入与 eaglepack 导出 ──
  const eagleBusy = ref<'import' | 'pack' | 'export' | null>(null)
  const eagleMsg = ref('')
  const eagleConflict = ref<'skip' | 'update'>('skip')
  const eagleIncludeOriginals = ref(true)

  async function onImportEagle(fromPack: boolean): Promise<void> {
    eagleBusy.value = fromPack ? 'pack' : 'import'
    eagleMsg.value = ''
    try {
      const picked = fromPack
        ? await window.api.photos.selectEaglePack()
        : await window.api.photos.selectFolder()
      if (!picked[0]) {
        eagleMsg.value = '已取消'
        return
      }
      const r = await window.api.photos.importEagle(picked[0], null, eagleConflict.value)
      eagleMsg.value =
        `新导入 ${r.imported}，更新 ${r.updated}，跳过 ${r.skipped}，缺原图 ${r.missing}，` +
        `结构异常 ${r.invalid}；新建文件夹 ${r.foldersCreated}，标注 ${r.annotations}`
      if (r.imported > 0 || r.updated > 0) {
        window.dispatchEvent(new CustomEvent('leaf:refresh-photos'))
      }
    } catch (error) {
      useToast().error('Eagle 导入失败', { description: (error as Error).message })
      eagleMsg.value = `导入失败：${(error as Error).message}`
    } finally {
      eagleBusy.value = null
    }
  }

  async function onExportEagle(): Promise<void> {
    eagleBusy.value = 'export'
    eagleMsg.value = ''
    try {
      const r = await window.api.photos.exportEagle({
        includeOriginals: eagleIncludeOriginals.value
      })
      if (r.canceled) {
        eagleMsg.value = '已取消导出'
      } else {
        const mb = (r.bytes / 1024 / 1024).toFixed(1)
        eagleMsg.value = `已导出 ${r.photos} 条（${mb} MB）：${r.path}${
          r.skippedMissing ? `；缺原图跳过 ${r.skippedMissing}` : ''
        }`
      }
    } catch (error) {
      useToast().error('Eagle 导出失败', { description: (error as Error).message })
      eagleMsg.value = `导出失败：${(error as Error).message}`
    } finally {
      eagleBusy.value = null
    }
  }

  // ── 导入元数据：IPTC/XMP 关键字自动转标签 ──
  const metadataKeywordsAsTags = ref(true)

  async function loadMetadataKeywordsAsTags(): Promise<void> {
    try {
      metadataKeywordsAsTags.value = await window.api.preferences.getMetadataKeywordsAsTags()
    } catch {
      metadataKeywordsAsTags.value = true
    }
  }

  async function toggleMetadataKeywordsAsTags(enabled: boolean): Promise<void> {
    const prev = metadataKeywordsAsTags.value
    metadataKeywordsAsTags.value = enabled
    try {
      metadataKeywordsAsTags.value = await window.api.preferences.setMetadataKeywordsAsTags(enabled)
      useToast().success(enabled ? '已开启元数据关键字转标签' : '已关闭元数据关键字转标签', {
        description: enabled
          ? '后续导入图片时读取 IPTC/XMP 关键字并加入素材标签'
          : '已有标签不受影响，后续导入不再自动添加'
      })
    } catch (error) {
      metadataKeywordsAsTags.value = prev
      useToast().error('保存失败', { description: (error as Error).message })
    }
  }

  // ── 截图设置（快捷键开关/格式/质量/保存路径/自动标签） ──
  const screenshotSettings = ref<ScreenshotSettings | null>(null)

  async function loadScreenshotSettings(): Promise<void> {
    try {
      screenshotSettings.value = await window.api.screenshot.getSettings()
    } catch (error) {
      useToast().error('读取截图设置失败', { description: (error as Error).message })
    }
  }

  async function patchScreenshot(patch: Partial<ScreenshotSettings>): Promise<void> {
    try {
      screenshotSettings.value = await window.api.screenshot.setSettings(patch)
    } catch (error) {
      // 主进程校验失败（如 saveDir 白名单）时回弹并明确提示（审查 P3-59）
      useToast().error('保存截图设置失败', { description: (error as Error).message })
      await loadScreenshotSettings()
    }
  }

  async function onPickScreenshotDir(): Promise<void> {
    // photos:selectFolder 返回路径数组，取第一个
    const dirs = await window.api.photos.selectFolder()
    if (dirs && dirs[0]) await patchScreenshot({ saveDir: dirs[0] })
  }

  // ── F8：剪贴板常驻监听自动导入 ──

  const clipboardWatchEnabled = ref(false)
  const clipboardWatchPaused = ref(false)
  const clipboardExcludedApps = ref('')
  const clipboardExcludedBusy = ref(false)

  async function loadClipboardWatch(): Promise<void> {
    try {
      const state = await window.api.clipboardWatch.getState()
      clipboardWatchEnabled.value = state.enabled
      clipboardWatchPaused.value = state.paused
      clipboardExcludedApps.value = await window.api.clipboardWatch.getExcludedApps()
    } catch {
      clipboardWatchEnabled.value = false
      clipboardWatchPaused.value = false
    }
  }

  async function saveClipboardExcludedApps(): Promise<void> {
    clipboardExcludedBusy.value = true
    try {
      clipboardExcludedApps.value = await window.api.clipboardWatch.setExcludedApps(
        clipboardExcludedApps.value
      )
      useToast().success('排除应用已保存')
    } catch (error) {
      useToast().error('保存失败', { description: (error as Error).message })
    } finally {
      clipboardExcludedBusy.value = false
    }
  }

  async function toggleClipboardWatch(on: boolean): Promise<void> {
    const prev = clipboardWatchEnabled.value
    clipboardWatchEnabled.value = on
    try {
      await window.api.clipboardWatch.setEnabled(on)
      useToast().success(on ? '剪贴板监听已开启' : '剪贴板监听已关闭', {
        description: on ? '复制文件或图片会自动入库' : undefined
      })
    } catch (error) {
      clipboardWatchEnabled.value = prev
      useToast().error('切换失败', { description: (error as Error).message })
    }
  }

  async function toggleClipboardPaused(paused: boolean): Promise<void> {
    const prev = clipboardWatchPaused.value
    clipboardWatchPaused.value = paused
    try {
      const state = await window.api.clipboardWatch.setPaused(paused)
      clipboardWatchPaused.value = state.paused
      useToast().info(paused ? '已暂停剪贴板导入' : '已继续剪贴板导入', {
        description: paused ? '暂停期间复制的内容不会补导入' : undefined
      })
    } catch (error) {
      clipboardWatchPaused.value = prev
      useToast().error('切换失败', { description: (error as Error).message })
    }
  }
  return {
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
  }
}
