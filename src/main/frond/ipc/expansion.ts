import { safeHandle } from '../../ipc/utils'
import { textExpansion, openAccessibilitySettings } from '../modules/textExpansion'
import {
  hyperKeyService,
  normalizeQuickPress,
  readHyperKeyConfig,
  writeHyperKeyConfig
} from '../modules/hyperKey'
import type { HyperKeySetResult } from '@shared/frond/wire/expansion'
import { asRecord, optBool } from './sanitize'

export function registerFrondExpansionIpcHandlers(): void {
  // ── 片段文本扩展 ──
  safeHandle('frond:expansion:getConfig', () => textExpansion.getStatus())
  safeHandle('frond:expansion:setConfig', (_e, raw: unknown) => {
    const o = asRecord(raw ?? {}, 'expansionConfig')
    const patch: { enabled?: boolean; soundOn?: boolean } = {}
    if (o.enabled !== undefined) patch.enabled = optBool(o.enabled, 'enabled')
    if (o.soundOn !== undefined) patch.soundOn = optBool(o.soundOn, 'soundOn')
    textExpansion.setConfig(patch)
    return textExpansion.getStatus()
  })
  safeHandle('frond:expansion:probe', () => textExpansion.probe(4000))
  safeHandle('frond:expansion:openAccessibility', () => {
    openAccessibilitySettings()
    return process.platform === 'darwin'
  })

  // ── Hyper Key（macOS） ──
  safeHandle('frond:hyperKey:getConfig', () => hyperKeyService.getStatus())
  safeHandle(
    'frond:hyperKey:setEnabled',
    async (_e, enabled: unknown): Promise<HyperKeySetResult> => {
      const nextEnabled = enabled === true
      if (!nextEnabled) {
        try {
          await hyperKeyService.disable()
        } catch {
          /* 忽略还原失败，配置仍落盘为关闭 */
        }
        const config = writeHyperKeyConfig({ enabled: false })
        return { ok: true, config }
      }
      if (!hyperKeyService.isSupported()) {
        return {
          ok: false,
          config: readHyperKeyConfig(),
          error: 'Hyper Key 目前仅支持 macOS（依赖系统 hidutil 重映射）'
        }
      }
      try {
        await hyperKeyService.enable()
        const config = writeHyperKeyConfig({ enabled: true })
        return { ok: true, config }
      } catch (error) {
        return { ok: false, config: readHyperKeyConfig(), error: (error as Error).message }
      }
    }
  )
  safeHandle('frond:hyperKey:setQuickPress', (_e, action: unknown): HyperKeySetResult => {
    const config = writeHyperKeyConfig({ quickPress: normalizeQuickPress(action) })
    return { ok: true, config }
  })
}
