/**
 * Frond · Hyper Key（方案 A：macOS hidutil 重映射 Caps Lock → F18 + F18 监听）
 *
 * 机制：
 * 1. hidutil 系统级重映射 Caps Lock → F18（HID 0x700000039 → 0x700000068），
 *    启用时应用、停用/退出时还原（不做 LaunchAgent 持久化）
 * 2. uiohook 监听 F18 keydown/keyup（UiohookKey.F18 = 101）：
 *    - 单按（< TAP_THRESHOLD_MS 且期间未触发命令）→ 快按行为（切换启动器 / 发送 ESC / 发送 Caps）
 *    - 按住 + 字母 → 交给已注册的 chord 分发器（Leaf 暂未接入两段式命令绑定，默认为空操作）
 *
 * 已知实验性限制：uiohook 只观察不拦截（按住 Hyper+字母时字母仍会敲进前台应用）；
 * 重映射是系统级的，与 Karabiner 等虚拟键盘驱动冲突；应用崩溃时重映射可能残留。
 * 非 macOS 平台明确不支持（supported=false），不伪造注册表改动。
 */
import { execFile, execFileSync } from 'child_process'
import { promisify } from 'util'
import { globalKeyHook } from './globalKeys'
import { keycodeToLetter } from './keycodes'
import { toggleLauncher as toggleLauncherWindow } from '../windows/LauncherWindowManager'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import type {
  HyperKeyConfig,
  HyperKeyStatus,
  QuickPressAction
} from '../../../shared/frond/wire/expansion'

const execFileAsync = promisify(execFile)

const HYPER_CONFIG_KEY = 'frond.hyperKey.config'
/** libuiohook F18 keycode（对齐 uiohook-napi UiohookKey.F18） */
export const HYPER_KEYCODE_F18 = 101
/** 单按判定阈值（ms）：按下到抬起短于此且期间未触发命令 → 快按 */
export const TAP_THRESHOLD_MS = 300
const HIDUTIL_CAPS_TO_F18 = JSON.stringify({
  UserKeyMapping: [
    {
      HIDKeyboardModifierMappingSrc: 0x700000039,
      HIDKeyboardModifierMappingDst: 0x700000068
    }
  ]
})
const HIDUTIL_CLEAR = JSON.stringify({ UserKeyMapping: [] })

const QUICK_PRESS_VALUES: QuickPressAction[] = ['toggle', 'escape', 'caps', 'nothing']

export function normalizeQuickPress(v: unknown): QuickPressAction {
  return QUICK_PRESS_VALUES.includes(v as QuickPressAction) ? (v as QuickPressAction) : 'toggle'
}

/** 单按判定（纯函数）：窗口期内且期间未触发命令 */
export function decideQuickPress(
  downAt: number,
  upAt: number,
  dispatchedDuringHold: boolean
): boolean {
  return !dispatchedDuringHold && upAt - downAt < TAP_THRESHOLD_MS
}

export function readHyperKeyConfig(): HyperKeyConfig {
  try {
    const data = frondPreferencesService.getJson<Partial<HyperKeyConfig>>(HYPER_CONFIG_KEY, {})
    return {
      enabled: data.enabled === true,
      quickPress: normalizeQuickPress(data.quickPress)
    }
  } catch {
    return { enabled: false, quickPress: 'toggle' }
  }
}

export function writeHyperKeyConfig(patch: Partial<HyperKeyConfig>): HyperKeyConfig {
  const next: HyperKeyConfig = { ...readHyperKeyConfig(), ...patch }
  next.enabled = next.enabled === true
  next.quickPress = normalizeQuickPress(next.quickPress)
  frondPreferencesService.setJson(HYPER_CONFIG_KEY, next)
  return next
}

export async function applyCapsRemap(): Promise<void> {
  await execFileAsync('hidutil', ['property', '--set', HIDUTIL_CAPS_TO_F18])
}

export async function clearCapsRemap(): Promise<void> {
  await execFileAsync('hidutil', ['property', '--set', HIDUTIL_CLEAR])
}

/** will-quit 用的同步版：避免异步 execFile 在退出窗口期没跑完导致系统映射残留 */
export function clearCapsRemapSync(): void {
  if (process.platform !== 'darwin') return
  execFileSync('hidutil', ['property', '--set', HIDUTIL_CLEAR])
}

type ChordDispatcher = (letter: string) => boolean

class HyperKeyService {
  private active = false
  private hyperHeld = false
  private downAt = 0
  private dispatchedDuringHold = false
  private unsubscribers: Array<() => void> = []
  private chordDispatcher: ChordDispatcher | null = null

  isSupported(): boolean {
    return process.platform === 'darwin'
  }

  isActive(): boolean {
    return this.active
  }

  /** 可选：未来接入两段式 chord 命令绑定时注入；未注入时 Hyper+字母不触发命令 */
  setChordDispatcher(dispatcher: ChordDispatcher | null): void {
    this.chordDispatcher = dispatcher
  }

  getStatus(): HyperKeyStatus {
    return {
      config: readHyperKeyConfig(),
      supported: this.isSupported(),
      active: this.active,
      platform: process.platform
    }
  }

  /** 启用：应用系统重映射 + 挂 uiohook 监听。重复调用幂等。 */
  async enable(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Hyper Key 目前仅支持 macOS（依赖系统 hidutil 重映射）')
    }
    if (this.active) return
    await applyCapsRemap()
    this.unsubscribers.push(
      globalKeyHook.onKeydown((e) => this.onKeydown(e.keycode)),
      globalKeyHook.onKeyup((e) => this.onKeyup(e.keycode))
    )
    this.active = true
  }

  /** 停用：还原系统重映射 + 解绑监听。重复调用幂等。 */
  async disable(): Promise<void> {
    if (!this.active) return
    this.active = false
    this.hyperHeld = false
    for (const off of this.unsubscribers) off()
    this.unsubscribers = []
    try {
      await clearCapsRemap()
    } catch {
      /* 非 macOS 或 hidutil 不可用：忽略 */
    }
  }

  /** 退出时同步清理（仅在 active 时执行） */
  disposeSync(): void {
    if (!this.active) return
    this.active = false
    this.hyperHeld = false
    for (const off of this.unsubscribers) off()
    this.unsubscribers = []
    try {
      clearCapsRemapSync()
    } catch {
      /* noop */
    }
  }

  private onKeydown(keycode: number): void {
    if (!this.active) return
    if (keycode === HYPER_KEYCODE_F18) {
      if (!this.hyperHeld) {
        this.hyperHeld = true
        this.downAt = Date.now()
        this.dispatchedDuringHold = false
      }
      return
    }
    if (!this.hyperHeld) return
    const letter = keycodeToLetter(keycode, false)
    if (letter && this.chordDispatcher?.(letter)) {
      this.dispatchedDuringHold = true
    }
  }

  private onKeyup(keycode: number): void {
    if (!this.active) return
    if (keycode === HYPER_KEYCODE_F18 && this.hyperHeld) {
      this.hyperHeld = false
      if (decideQuickPress(this.downAt, Date.now(), this.dispatchedDuringHold)) {
        this.runQuickPress()
      }
    }
  }

  private runQuickPress(): void {
    const { quickPress } = readHyperKeyConfig()
    switch (quickPress) {
      case 'toggle':
        void toggleLauncherWindow()
        break
      case 'escape':
      case 'caps': {
        // ESC(53) / 真 Caps(57)：osascript 合成事件在 HID 层之上，不会被 hidutil 二次改写
        const key = quickPress === 'escape' ? 53 : 57
        execFile('osascript', [
          '-e',
          `tell application "System Events" to key code ${key}`
        ]).unref?.()
        break
      }
      case 'nothing':
        break
    }
  }
}

export const hyperKeyService = new HyperKeyService()
