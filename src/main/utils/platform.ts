/**
 * Leaf · 平台差异集中工具
 *
 * 目标：把所有 process.platform === 'darwin' / 'win32' / 'linux' 分支
 * 集中到这一处。模块代码直接 import 语义化函数（isMac / isWin / isLinux），
 * 不再散落字符串判断。
 *
 * 来源：docs/DECISIONS.md「平台差异集中化」（P1-4）
 */

const PLATFORM = {
  darwin: 'darwin',
  win32: 'win32',
  linux: 'linux'
} as const

export type Platform = (typeof PLATFORM)[keyof typeof PLATFORM]

export function isMac(): boolean {
  return process.platform === PLATFORM.darwin
}

export function isWin(): boolean {
  return process.platform === PLATFORM.win32
}

export function isLinux(): boolean {
  return process.platform === PLATFORM.linux
}

/**
 * 当前是否处于 Linux Wayland 桌面会话（含仅 Wayland、无 X11 DISPLAY 的场景）。
 * 仅用于需要显式降级 X11 专属能力的模块（uiohook、xdotool 前台检测等）。
 */
function isLinuxWaylandSession(): boolean {
  if (!isLinux()) return false
  const sessionType = (process.env.XDG_SESSION_TYPE ?? '').toLowerCase()
  if (sessionType === 'wayland') return true
  return Boolean(process.env.WAYLAND_DISPLAY) && !process.env.DISPLAY
}

/**
 * Linux 下是否存在可用的 X11 会话（Wayland 会话即使带 XWayland 也视为不可用：
 * uiohook/X11 前台检测只能观察 XWayland 窗口，无法覆盖原生 Wayland 应用）。
 */
export function hasLinuxX11Session(): boolean {
  if (!isLinux()) return false
  if (isLinuxWaylandSession()) return false
  return Boolean(process.env.DISPLAY)
}
