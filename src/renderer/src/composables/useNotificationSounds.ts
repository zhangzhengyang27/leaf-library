/**
 * 通知提示音效（Eagle 对齐，4 个事件）：
 * 删除素材 / 删除文件夹 / 完成屏幕截图 / 浏览器扩展收藏图片。
 *
 * 零音频资源：用 Web Audio 合成短提示音，不增加安装包体积，也不依赖系统音效文件；
 * 总开关与 4 个事件开关独立于「弹出通知」，持久化在 localStorage。
 */
import { reactive, ref } from 'vue'

export type NotificationSoundEvent =
  'delete-items' | 'delete-folder' | 'screenshot' | 'extension-collect'

export interface NotificationSoundOption {
  id: NotificationSoundEvent
  label: string
}

export const NOTIFICATION_SOUND_OPTIONS: readonly NotificationSoundOption[] = [
  { id: 'delete-items', label: '删除素材时播放提示音' },
  { id: 'delete-folder', label: '删除文件夹时播放提示音' },
  { id: 'screenshot', label: '屏幕截图完成时播放提示音' },
  { id: 'extension-collect', label: '浏览器扩展收藏图片时播放提示音' }
]

export interface NotificationTone {
  freq: number
  start: number
  dur: number
  type: OscillatorType
}

/** 每个事件一组短音型（频率/起始偏移/时长），听感上可区分 */
export const NOTIFICATION_SOUND_PATTERNS: Record<NotificationSoundEvent, NotificationTone[]> = {
  'delete-items': [
    { freq: 520, start: 0, dur: 0.1, type: 'triangle' },
    { freq: 360, start: 0.1, dur: 0.14, type: 'triangle' }
  ],
  'delete-folder': [
    { freq: 440, start: 0, dur: 0.09, type: 'triangle' },
    { freq: 350, start: 0.09, dur: 0.09, type: 'triangle' },
    { freq: 260, start: 0.18, dur: 0.16, type: 'triangle' }
  ],
  screenshot: [
    { freq: 1400, start: 0, dur: 0.045, type: 'square' },
    { freq: 980, start: 0.065, dur: 0.075, type: 'square' }
  ],
  'extension-collect': [
    { freq: 660, start: 0, dur: 0.09, type: 'sine' },
    { freq: 880, start: 0.09, dur: 0.09, type: 'sine' },
    { freq: 1320, start: 0.18, dur: 0.18, type: 'sine' }
  ]
}

const MASTER_KEY = 'leaf.notify.sound.master'
const EVENT_KEY_PREFIX = 'leaf.notify.sound.'

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

export const notificationSoundMaster = ref(storageGet(MASTER_KEY) !== '0')
export const notificationSoundEvents = reactive<Record<NotificationSoundEvent, boolean>>({
  'delete-items': storageGet(`${EVENT_KEY_PREFIX}delete-items`) !== '0',
  'delete-folder': storageGet(`${EVENT_KEY_PREFIX}delete-folder`) !== '0',
  screenshot: storageGet(`${EVENT_KEY_PREFIX}screenshot`) !== '0',
  'extension-collect': storageGet(`${EVENT_KEY_PREFIX}extension-collect`) !== '0'
})

export function setNotificationSoundMaster(enabled: boolean): void {
  notificationSoundMaster.value = enabled
  storageSet(MASTER_KEY, enabled ? '1' : '0')
}

export function setNotificationSoundEvent(event: NotificationSoundEvent, enabled: boolean): void {
  notificationSoundEvents[event] = enabled
  storageSet(`${EVENT_KEY_PREFIX}${event}`, enabled ? '1' : '0')
}

export function shouldPlayNotificationSound(
  event: NotificationSoundEvent,
  master: boolean = notificationSoundMaster.value,
  events: Record<NotificationSoundEvent, boolean> = notificationSoundEvents
): boolean {
  return master && events[event] !== false
}

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (audioCtx) return audioCtx
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audioCtx = new Ctor()
    return audioCtx
  } catch {
    return null
  }
}

/** 播放指定事件提示音；总开关/事件开关关闭或环境无 Web Audio 时静默跳过 */
export function playNotificationSound(event: NotificationSoundEvent): void {
  if (!shouldPlayNotificationSound(event)) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    const now = ctx.currentTime + 0.01
    const masterGain = ctx.createGain()
    masterGain.gain.value = 0.06
    masterGain.connect(ctx.destination)
    for (const tone of NOTIFICATION_SOUND_PATTERNS[event]) {
      const osc = ctx.createOscillator()
      osc.type = tone.type
      osc.frequency.setValueAtTime(tone.freq, now + tone.start)
      const gain = ctx.createGain()
      const startAt = now + tone.start
      const endAt = startAt + tone.dur
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(1, startAt + Math.min(0.012, tone.dur / 3))
      gain.gain.exponentialRampToValueAtTime(0.0001, endAt)
      osc.connect(gain)
      gain.connect(masterGain)
      osc.start(startAt)
      osc.stop(endAt + 0.03)
    }
  } catch {
    /* 音频播放失败不影响业务操作 */
  }
}
