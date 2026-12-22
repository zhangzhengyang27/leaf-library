/**
 * 色彩管理配置持久化（userData/display.json）。
 *
 * 必须在 app ready 前调用 `initDisplayConfig`：Chromium 的
 * `--force-color-profile` 开关只在进程启动阶段生效。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  DEFAULT_DISPLAY_COLOR_PROFILE,
  displayColorProfileSwitch,
  isDisplayColorProfile,
  normalizeDisplayColorProfile,
  type DisplayColorProfile,
  type DisplayColorProfileSetResult,
  type DisplayColorProfileState
} from '../../shared/colorManagement'

interface DisplayConfigFile {
  colorProfile: DisplayColorProfile
}

let configPath = ''
let currentProfile: DisplayColorProfile = DEFAULT_DISPLAY_COLOR_PROFILE
let appliedProfile: DisplayColorProfile = DEFAULT_DISPLAY_COLOR_PROFILE

export type CommandLineSwitchAppender = (key: string, value: string) => void

export function readDisplayConfig(file: string): DisplayConfigFile {
  try {
    if (!existsSync(file)) return { colorProfile: DEFAULT_DISPLAY_COLOR_PROFILE }
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { colorProfile?: unknown } | null
    return { colorProfile: normalizeDisplayColorProfile(parsed?.colorProfile) }
  } catch {
    return { colorProfile: DEFAULT_DISPLAY_COLOR_PROFILE }
  }
}

export function writeDisplayConfig(file: string, config: DisplayConfigFile): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}

/**
 * 初始化配置并把色彩配置开关注入 Chromium 命令行。
 * 返回实际落盘/生效的 profile，供启动日志核对。
 */
export function initDisplayConfig(
  file: string,
  appendSwitch?: CommandLineSwitchAppender
): DisplayColorProfile {
  configPath = file
  const config = readDisplayConfig(file)
  currentProfile = config.colorProfile
  appliedProfile = config.colorProfile
  const switchValue = displayColorProfileSwitch(currentProfile)
  if (switchValue && appendSwitch) appendSwitch('force-color-profile', switchValue)
  return currentProfile
}

export function getDisplayColorProfile(): DisplayColorProfile {
  return currentProfile
}

export function getDisplayColorProfileState(): DisplayColorProfileState {
  return {
    profile: currentProfile,
    appliedProfile,
    restartRequired: currentProfile !== appliedProfile
  }
}

export function setDisplayColorProfile(input: unknown): DisplayColorProfileSetResult {
  if (!isDisplayColorProfile(input)) {
    return {
      ok: false,
      error: '无效的色彩管理选项',
      ...getDisplayColorProfileState()
    }
  }
  currentProfile = input
  if (configPath) writeDisplayConfig(configPath, { colorProfile: currentProfile })
  return { ok: true, ...getDisplayColorProfileState() }
}
