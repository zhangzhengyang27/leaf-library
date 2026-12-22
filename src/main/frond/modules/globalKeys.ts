/**
 * Frond · 全局按键监听服务（文本扩展与 Hyper Key 的共享基础设施）
 *
 * uiohook-napi（N-API 预编译，无需 electron-rebuild）监听系统级按键：
 * - 惰性加载：仅在有订阅者时动态 import 并 start，最后一个订阅者注销后 stop
 * - 优雅降级：macOS 需辅助功能授权，start 失败/未授权时 available=false
 * - 不吞事件：libuiohook 事件 tap 只观察不拦截，宿主应用照常收到按键
 */
import type { BrowserWindow } from 'electron'
import { hasLinuxX11Session, isLinux } from '../../utils/platform'

export interface GlobalKeyEvent {
  /** uiohook 原生 keycode */
  keycode: number
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

type KeyListener = (e: GlobalKeyEvent) => void

interface HookModule {
  uIOhook: {
    on(event: 'keydown', cb: (e: GlobalKeyEvent) => void): void
    on(event: 'keyup', cb: (e: GlobalKeyEvent) => void): void
    start(): Promise<void> | void
    stop(): Promise<void> | void
  }
}

export class GlobalKeyHookService {
  private mod: HookModule | null = null
  private started = false
  private available = true
  private startPromise: Promise<void> | null = null
  private downListeners = new Set<KeyListener>()
  private upListeners = new Set<KeyListener>()
  /** start/stop 操作串行链，防止 stop 在飞时新订阅误判已启动 */
  private seq: Promise<unknown> = Promise.resolve()

  isAvailable(): boolean {
    if (isLinux() && !hasLinuxX11Session()) return false
    return this.available
  }

  isStarted(): boolean {
    return this.started
  }

  listenerCount(): number {
    return this.downListeners.size + this.upListeners.size
  }

  onKeydown(listener: KeyListener): () => void {
    this.downListeners.add(listener)
    void this.ensureStarted()
    return () => {
      this.downListeners.delete(listener)
      void this.maybeStop()
    }
  }

  onKeyup(listener: KeyListener): () => void {
    this.upListeners.add(listener)
    void this.ensureStarted()
    return () => {
      this.upListeners.delete(listener)
      void this.maybeStop()
    }
  }

  private enqueue(op: () => Promise<void>): Promise<void> {
    const run = this.seq.then(op, op)
    this.seq = run.catch(() => undefined)
    return run
  }

  private ensureStarted(): Promise<void> {
    return this.enqueue(async () => {
      if (this.started) return
      if (!this.startPromise) {
        this.startPromise = this.doStart().finally(() => {
          this.startPromise = null
        })
      }
      await this.startPromise
      // start 在飞期间订阅者已全部退订：立即停掉，不让无监听钩子常驻
      if (this.downListeners.size === 0 && this.upListeners.size === 0 && this.mod) {
        try {
          await this.mod.uIOhook.stop()
        } catch {
          /* noop */
        }
        this.started = false
      }
    })
  }

  private async doStart(): Promise<void> {
    // uiohook-napi 在 Linux 上仅支持 X11（XRecord）；纯 Wayland/无 DISPLAY 时
    // 原生库的 XOpenDisplay 失败会直接终止进程，这里提前降级为不可用。
    if (isLinux() && !hasLinuxX11Session()) {
      this.available = false
      console.warn('[GlobalKeys] 当前为 Wayland 或无 X11 会话，跳过全局按键监听')
      return
    }
    try {
      if (!this.mod) {
        // 惰性 import：原生模块仅在真正需要全局按键时加载
        this.mod = (await import('uiohook-napi')) as unknown as HookModule
        this.mod.uIOhook.on('keydown', (e) => {
          for (const l of this.downListeners) l(e)
        })
        this.mod.uIOhook.on('keyup', (e) => {
          for (const l of this.upListeners) l(e)
        })
      }
      await this.mod.uIOhook.start()
      this.started = true
      this.available = true
    } catch (error) {
      this.available = false
      console.warn(
        '[GlobalKeys] 全局按键监听启动失败（可能缺少辅助功能授权）:',
        (error as Error).message
      )
    }
  }

  private maybeStop(): Promise<void> {
    return this.enqueue(async () => {
      if (this.downListeners.size > 0 || this.upListeners.size > 0) return
      if (!this.started || !this.mod) return
      try {
        await this.mod.uIOhook.stop()
      } catch {
        /* noop */
      }
      this.started = false
    })
  }

  /** 测试/退出清理：强制停止并清空监听 */
  async dispose(): Promise<void> {
    this.downListeners.clear()
    this.upListeners.clear()
    await this.maybeStop()
  }
}

export const globalKeyHook = new GlobalKeyHookService()

/** 权限诊断：启动监听后等待用户按任意键，收到事件 = 全局监听正常 */
export function probeGlobalKeys(
  timeoutMs = 4000
): Promise<{ received: boolean; timeoutMs: number }> {
  return new Promise((resolve) => {
    let off: (() => void) | null = null
    let done = false
    const finish = (received: boolean): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      off?.()
      resolve({ received, timeoutMs })
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    off = globalKeyHook.onKeydown(() => finish(true))
  })
}

/** 本应用窗口持有焦点时返回 true（扩展引擎在该状态下不触发，避免自己扩自己） */
export function hasFocusedFrondWindow(windows: BrowserWindow[]): boolean {
  return windows.some((w) => !w.isDestroyed() && w.isFocused())
}
