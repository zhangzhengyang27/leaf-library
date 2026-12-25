/**
 * 系统命令元数据与平台可用性（主进程执行端 + 启动器根搜索共用）。
 * 与 Frond 对齐：锁屏/睡眠/屏保/重启/关机/清空回收站/静音切换/显示桌面 +
 * 媒体控制（播放暂停、上一首、下一首）+ 音量五档；全部走主进程 execFile 参数数组，无 shell 拼接。
 */
export type SystemCommandPlatform = 'darwin' | 'win32' | 'linux'

export interface SystemCommandMeta {
  id: string
  title: string
  subtitle: string
}

export const SYSTEM_COMMAND_META: readonly SystemCommandMeta[] = [
  { id: 'system.lock', title: '锁定屏幕', subtitle: '立即锁屏' },
  { id: 'system.sleep', title: '睡眠', subtitle: '系统休眠' },
  { id: 'system.screensaver', title: '屏保', subtitle: '启动屏幕保护' },
  { id: 'system.restart', title: '重启', subtitle: '重新启动系统' },
  { id: 'system.shutdown', title: '关机', subtitle: '关闭计算机' },
  { id: 'system.emptyTrash', title: '清空废纸篓', subtitle: '清空系统废纸篓 / 回收站' },
  { id: 'system.muteToggle', title: '静音切换', subtitle: '切换系统静音' },
  { id: 'system.showDesktop', title: '显示桌面', subtitle: '最小化全部窗口' },
  { id: 'system.playPause', title: '播放 / 暂停', subtitle: '切换媒体播放' },
  { id: 'system.nextTrack', title: '下一首', subtitle: '切换到下一曲目' },
  { id: 'system.previousTrack', title: '上一首', subtitle: '切换到上一曲目' },
  { id: 'system.volume0', title: '音量 0%', subtitle: '静音' },
  { id: 'system.volume25', title: '音量 25%', subtitle: '设置系统音量' },
  { id: 'system.volume50', title: '音量 50%', subtitle: '设置系统音量' },
  { id: 'system.volume75', title: '音量 75%', subtitle: '设置系统音量' },
  { id: 'system.volume100', title: '音量 100%', subtitle: '设置系统音量' }
] as const

const META_BY_ID = new Map(SYSTEM_COMMAND_META.map((m) => [m.id, m]))

export const SUPPORTED_SYSTEM_PLATFORMS: readonly SystemCommandPlatform[] = [
  'darwin',
  'win32',
  'linux'
]

export const VOLUME_PRESETS = [0, 25, 50, 75, 100] as const

export function isSupportedSystemPlatform(platform: string): platform is SystemCommandPlatform {
  return (SUPPORTED_SYSTEM_PLATFORMS as readonly string[]).includes(platform)
}

/** 某平台支持的系统命令 id（三平台对齐：当前同一套命令，命令缺失时返回明确错误） */
export function systemCommandIdsForPlatform(platform: string): string[] {
  return isSupportedSystemPlatform(platform) ? SYSTEM_COMMAND_META.map((m) => m.id) : []
}

export function getSystemCommandMeta(id: string): SystemCommandMeta | undefined {
  return META_BY_ID.get(id)
}

export function isSupportedSystemCommand(id: string, platform: string): boolean {
  return isSupportedSystemPlatform(platform) && META_BY_ID.has(id)
}

export function systemCommandKey(id: string): string {
  return `syscmd:${id}`
}

export function systemCommandSearchText(meta: SystemCommandMeta): string {
  return `${meta.title} ${meta.subtitle} ${meta.id}`
}

/** 'system.volume25' → 25；仅接受预设档位且拒绝前导零，校验后才允许进入命令参数 */
export function volumePercentOf(id: string): number | null {
  const m = /^system\.volume((?:0|100|[1-9]\d?))$/.exec(id)
  if (!m) return null
  const pct = Number(m[1])
  return (VOLUME_PRESETS as readonly number[]).includes(pct) ? pct : null
}

/** 音量档位 id（供元数据生成/测试使用） */
export function volumeCommandId(pct: number): string {
  return `system.volume${pct}`
}

/** macOS NSSystemDefined 媒体事件 data1 编码：键码 << 16 | 键状态 << 8（0xA 按下 / 0xB 抬起） */
export function mediaKeyData1(keycode: number, pressed: boolean): number {
  return (keycode << 16) | ((pressed ? 0xa : 0xb) << 8)
}

export const MAC_MEDIA_KEYCODES = { playPause: 16, nextTrack: 19, previousTrack: 20 } as const
