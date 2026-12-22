/**
 * 网络代理配置（应用级）：读取 userData/proxy.json，并把规则应用到：
 * - session.defaultSession（主窗口、AI/更新等 Chromium 网络）
 * - persist:leaf-mini-browser（内置迷你浏览器独立会话）
 * 说明：Node 侧直接使用 undici/全局 fetch 的请求不经过 Chromium 代理栈，属已知边界。
 */
import { session } from 'electron'
import { MINI_BROWSER_PARTITION } from '@shared/miniBrowser'
import {
  DEFAULT_PROXY_SETTINGS,
  buildProxyConfig,
  normalizeProxySettings,
  validateProxySettings,
  type ProxySettings,
  type ProxySettingsSetResult
} from '../../shared/proxySettings'
import { readProxyFile, writeProxyFile } from './proxyStore'

let configPath = ''
let current: ProxySettings = { ...DEFAULT_PROXY_SETTINGS }

export function initProxyConfig(file: string): ProxySettings {
  configPath = file
  current = readProxyFile(file)
  return { ...current }
}

export function getProxySettings(): ProxySettings {
  return { ...current }
}

async function applyToSessions(settings: ProxySettings): Promise<void> {
  const config = buildProxyConfig(settings)
  await session.defaultSession.setProxy(config)
  await session.fromPartition(MINI_BROWSER_PARTITION).setProxy(config)
}

/** 启动时应用已落盘配置（app whenReady 后、创建窗口前调用） */
export async function applyProxyConfig(): Promise<void> {
  await applyToSessions(current)
}

export async function setProxySettings(input: unknown): Promise<ProxySettingsSetResult> {
  const next = normalizeProxySettings(input)
  const error = validateProxySettings(next)
  if (error) return { ok: false, error, settings: { ...current } }
  const previous = current
  try {
    await applyToSessions(next)
  } catch (err) {
    current = previous
    try {
      await applyToSessions(previous)
    } catch {
      /* 回滚失败不覆盖原始错误 */
    }
    return {
      ok: false,
      error: `应用代理失败：${err instanceof Error ? err.message : String(err)}`,
      settings: { ...current }
    }
  }
  current = next
  if (configPath) {
    try {
      writeProxyFile(configPath, current)
    } catch (err) {
      return {
        ok: false,
        error: `代理已生效但保存配置失败：${err instanceof Error ? err.message : String(err)}`,
        settings: { ...current }
      }
    }
  }
  return { ok: true, settings: { ...current } }
}
