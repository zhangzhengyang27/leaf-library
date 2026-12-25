/**
 * 色彩管理（对齐 Eagle：未管理 / sRGB / Display P3）。
 *
 * Chromium 的 `--force-color-profile` 只在应用启动前生效，因此设置落盘到
 * userData/display.json，由主进程在 app ready 之前读取并注入命令行开关。
 */
export type DisplayColorProfile = 'unmanaged' | 'srgb' | 'display-p3'

export interface DisplayColorProfileOption {
  id: DisplayColorProfile
  label: string
  description: string
}

export interface DisplayColorProfileState {
  profile: DisplayColorProfile
  appliedProfile: DisplayColorProfile
  restartRequired: boolean
}

export interface DisplayColorProfileSetResult extends DisplayColorProfileState {
  ok: boolean
  error?: string
}

export const DEFAULT_DISPLAY_COLOR_PROFILE: DisplayColorProfile = 'unmanaged'

export const DISPLAY_COLOR_PROFILE_OPTIONS: DisplayColorProfileOption[] = [
  {
    id: 'unmanaged',
    label: '未管理',
    description: '不对颜色做特殊处理，直接使用系统当前色彩配置（默认，对齐 Eagle）'
  },
  {
    id: 'srgb',
    label: 'sRGB',
    description: '网页与大多数显示设备的标准色彩空间，适合跨设备保持颜色一致'
  },
  {
    id: 'display-p3',
    label: 'Display P3',
    description: '更宽广的色彩空间，适合支持 Display P3 的显示器与广色域工作流'
  }
]

export function isDisplayColorProfile(value: unknown): value is DisplayColorProfile {
  return value === 'unmanaged' || value === 'srgb' || value === 'display-p3'
}

export function normalizeDisplayColorProfile(value: unknown): DisplayColorProfile {
  return isDisplayColorProfile(value) ? value : DEFAULT_DISPLAY_COLOR_PROFILE
}

/**
 * 映射到 Chromium `--force-color-profile` 参数值。
 * 未管理返回 null，表示不注入开关、沿用系统默认色彩配置。
 */
export function displayColorProfileSwitch(profile: DisplayColorProfile): string | null {
  if (profile === 'srgb') return 'srgb'
  if (profile === 'display-p3') return 'display-p3'
  return null
}

export function displayColorProfileLabel(profile: DisplayColorProfile): string {
  return DISPLAY_COLOR_PROFILE_OPTIONS.find((item) => item.id === profile)?.label ?? '未管理'
}
