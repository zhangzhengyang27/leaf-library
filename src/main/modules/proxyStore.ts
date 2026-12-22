/**
 * 代理配置持久化（userData/proxy.json），纯文件 IO 不依赖 Electron，便于单测。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  DEFAULT_PROXY_SETTINGS,
  normalizeProxySettings,
  validateProxySettings,
  type ProxySettings
} from '../../shared/proxySettings'

export function readProxyFile(file: string): ProxySettings {
  try {
    if (!existsSync(file)) return { ...DEFAULT_PROXY_SETTINGS }
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    const settings = normalizeProxySettings(parsed)
    return validateProxySettings(settings) === null ? settings : { ...DEFAULT_PROXY_SETTINGS }
  } catch {
    return { ...DEFAULT_PROXY_SETTINGS }
  }
}

export function writeProxyFile(file: string, settings: ProxySettings): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}
