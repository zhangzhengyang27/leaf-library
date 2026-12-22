/**
 * Frond · 片段文本扩展引擎（Raycast Snippets 模式）
 *
 * 全局监听按键（globalKeyHook），在任意应用里键入触发词（如 ";brb"）+ 分隔符后：
 * 1. 注入 N 次退格删掉触发词与分隔符
 * 2. 短 ASCII 文本直接键入；其余写入系统剪贴板（保存旧内容）+ 模拟粘贴 + 延迟还原
 *
 * 约束：
 * - Leaf 自身窗口持有焦点时不触发（避免自己扩自己）
 * - macOS 监听与注入需辅助功能授权，未授权时钩子静默降级
 * - 仅在「总开关开启且确有触发词」时订阅全局键钩子（uiohook 覆盖键鼠全套事件，零触发词不常驻）
 * - 注入期间（~600ms）不再触发，防止连环扩展
 */
import { app, BrowserWindow, clipboard, ClipboardItem, shell } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'
import {
  globalKeyHook,
  hasFocusedFrondWindow,
  probeGlobalKeys,
  type GlobalKeyEvent
} from './globalKeys'
import { isDirectTypable } from '../utils/pasteKeystroke'
import {
  applyDynamicParams,
  extractDynamicParams,
  htmlToPlainText,
  renderExpansionWithCursor
} from './expansionTemplate'
import { showInputBox } from '../utils/inputBox'
import { hasLinuxX11Session, isLinux, isMac, isWin } from '../../utils/platform'
import { ExpansionBuffer, type ExpansionHit, type ExpansionTrigger } from './expansionBuffer'
import { snippetRepository } from '../db/repos/SnippetRepository'
import { frondPreferencesService } from '../services/FrondPreferencesService'
import { log } from '../../services/LogService'
import { runPowerShell } from '../services/system/powershell'
import type {
  ExpansionConfig,
  ExpansionProbeResult,
  ExpansionStatus
} from '../../../shared/frond/wire/expansion'

const execFileAsync = promisify(execFile)

const EXPANSION_CONFIG_KEY = 'frond.expansion.config'
const CLIPBOARD_RESTORE_DELAY_MS = 600
const DEFAULT_CONFIG: ExpansionConfig = { enabled: true, soundOn: false }

function sanitizeConfig(raw: Partial<ExpansionConfig> | null | undefined): ExpansionConfig {
  return {
    enabled: raw?.enabled !== false,
    soundOn: raw?.soundOn === true
  }
}

// ── 平台按键注入计划（纯函数，便于单测三平台分支） ──

export type InjectionPlan =
  { tool: 'powershell'; script: string } | { tool: 'exec'; command: string; args: string[] }

export function buildBackspaceTextPlan(
  platform: NodeJS.Platform,
  backspaceCount: number,
  text: string
): InjectionPlan {
  const bs = Math.max(0, Math.floor(backspaceCount))
  if (platform === 'win32') {
    const escaped = text
      .replace(/([+^%~(){}[\]])/g, '{$1}')
      .replace(/\n/g, '{ENTER}')
      .replace(/\t/g, '{TAB}')
      .replace(/'/g, "''")
    return {
      tool: 'powershell',
      script:
        `Add-Type -AssemblyName System.Windows.Forms\n` +
        `[System.Windows.Forms.SendKeys]::SendWait('${bs > 0 ? `{BS ${bs}}` : ''}${escaped}')`
    }
  }
  if (platform === 'darwin') {
    const statements: string[] = []
    for (let i = 0; i < bs; i += 1) statements.push('key code 51')
    const lines = text.split('\n')
    lines.forEach((line, i) => {
      if (i > 0) statements.push('key code 36')
      const segments = line.split('\t')
      segments.forEach((seg, j) => {
        if (j > 0) statements.push('key code 48')
        if (seg) statements.push(`keystroke "${seg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
      })
    })
    return {
      tool: 'exec',
      command: 'osascript',
      args: ['-e', `tell application "System Events"\n  ${statements.join('\n  ')}\nend tell`]
    }
  }
  const args = ['key', '--clearmodifiers']
  for (let i = 0; i < bs; i += 1) args.push('BackSpace')
  args.push('type', '--clearmodifiers', '--delay', '5', '--', text)
  return { tool: 'exec', command: 'xdotool', args }
}

export function buildBackspacePastePlan(
  platform: NodeJS.Platform,
  backspaceCount: number
): InjectionPlan {
  const bs = Math.max(0, Math.floor(backspaceCount))
  if (platform === 'win32') {
    return {
      tool: 'powershell',
      script:
        `Add-Type -AssemblyName System.Windows.Forms\n` +
        `[System.Windows.Forms.SendKeys]::SendWait('${bs > 0 ? `{BS ${bs}}` : ''}^v')`
    }
  }
  if (platform === 'darwin') {
    const script = `
tell application "System Events"
  repeat ${bs} times
    key code 51
  end repeat
  keystroke "v" using command down
end tell`
    return { tool: 'exec', command: 'osascript', args: ['-e', script] }
  }
  const args = ['key', '--clearmodifiers']
  for (let i = 0; i < bs; i += 1) args.push('BackSpace')
  args.push('ctrl+v')
  return { tool: 'exec', command: 'xdotool', args }
}

export function buildLeftArrowPlan(platform: NodeJS.Platform, count: number): InjectionPlan {
  const n = Math.max(0, Math.floor(count))
  if (platform === 'win32') {
    return {
      tool: 'powershell',
      script:
        `Add-Type -AssemblyName System.Windows.Forms\n` +
        `[System.Windows.Forms.SendKeys]::SendWait('{LEFT ${n}}')`
    }
  }
  if (platform === 'darwin') {
    const script = `tell application "System Events"\n  repeat ${n} times\n    key code 123\n  end repeat`
    return { tool: 'exec', command: 'osascript', args: ['-e', script] }
  }
  const args = ['key', '--clearmodifiers']
  for (let i = 0; i < n; i += 1) args.push('Left')
  return { tool: 'exec', command: 'xdotool', args }
}

async function executePlan(plan: InjectionPlan): Promise<void> {
  if (plan.tool === 'powershell') {
    await runPowerShell(plan.script, 10_000)
    return
  }
  await execFileAsync(plan.command, plan.args, { timeout: 10_000 })
}

async function renderTemplate(text: string): Promise<{ text: string; cursorIndex: number | null }> {
  let clip = ''
  try {
    clip = await clipboard.readText()
  } catch {
    /* 剪贴板不可读时占位符渲染为空串 */
  }
  return renderExpansionWithCursor(text, {
    now: new Date(),
    clipboardText: () => clip
  })
}

/** Electron 44 剪贴板异步 + MIME 化：完整快照旧剪贴板各 item 的 flavor 以便原样还原 */
interface ClipboardSnapshot {
  items: Array<Record<string, string | Blob>>
  text: string
}

async function captureClipboardSnapshot(): Promise<ClipboardSnapshot> {
  let text = ''
  try {
    text = await clipboard.readText()
  } catch {
    /* ignore */
  }
  const items: Array<Record<string, string | Blob>> = []
  try {
    for (const item of await clipboard.read()) {
      const record: Record<string, string | Blob> = {}
      for (const mime of item.types) {
        try {
          const value = await item.getType(mime)
          if (typeof value === 'string') record[mime] = value
          else if (typeof Blob !== 'undefined' && value instanceof Blob) record[mime] = value
        } catch {
          /* 单个 MIME 读失败忽略，其余 flavor 仍可还原 */
        }
      }
      if (Object.keys(record).length > 0) items.push(record)
    }
  } catch {
    /* 空剪贴板 / 读取不可用 */
  }
  return { items, text }
}

async function restoreClipboardSnapshot(snapshot: ClipboardSnapshot): Promise<void> {
  if (snapshot.items.length > 0) {
    try {
      await clipboard.write(snapshot.items.map((record) => new ClipboardItem(record)))
      return
    } catch {
      /* 个别平台 flavor 不可写时退回纯文本 */
    }
  }
  if (snapshot.text) {
    await clipboard.writeText(snapshot.text)
  } else if (snapshot.items.length === 0) {
    clipboard.clear()
  }
}

/** 扩展完成后提示音（mac afplay / win SystemSounds），失败静默 */
function playExpansionSound(): void {
  try {
    if (process.platform === 'darwin') {
      void execFileAsync('afplay', ['/System/Library/Sounds/Pop.aiff'], { timeout: 3000 }).catch(
        () => {}
      )
    } else if (process.platform === 'win32') {
      void runPowerShell('[System.Media.SystemSounds]::Asterisk.Play()', 3000).catch(() => {})
    }
  } catch (e) {
    log.warn('text-expansion', '提示音播放失败（已忽略）', e)
  }
}

/** 程序化写剪贴板后刷新素材自动导入监听基线，避免片段内容混入剪贴板历史 */
function markInternalClipboardWrite(): void {
  void import('../../services/ClipboardWatcherService')
    .then(({ clipboardWatcherService }) => clipboardWatcherService.markInternalWrite())
    .catch(() => {})
}

export function openAccessibilitySettings(): void {
  if (process.platform === 'darwin') {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
    )
  }
}

export class TextExpansionService {
  private buffer = new ExpansionBuffer()
  private stopListening: (() => void) | null = null
  private started = false
  private quitHookInstalled = false
  private expanding = false
  private triggersStale = true
  private pendingRestore: (() => void) | null = null
  private expansionClipboardText: string | null = null

  private readConfig(): ExpansionConfig {
    try {
      return sanitizeConfig(
        frondPreferencesService.getJson<Partial<ExpansionConfig>>(EXPANSION_CONFIG_KEY, {})
      )
    } catch {
      return { ...DEFAULT_CONFIG }
    }
  }

  private writeConfig(patch: Partial<ExpansionConfig>): ExpansionConfig {
    const next = sanitizeConfig({ ...this.readConfig(), ...patch })
    frondPreferencesService.setJson(EXPANSION_CONFIG_KEY, next)
    return next
  }

  private loadTriggers(): void {
    if (!this.triggersStale) return
    try {
      const snippets = snippetRepository.getSnippets({ isDeleted: false })
      const triggers: ExpansionTrigger[] = snippets
        .filter((s) => s.trigger && s.trigger.trim())
        .map((s) => ({
          trigger: s.trigger!.trim(),
          text: s.contents[0]?.value ?? '',
          contentType: s.contents[0]?.contentType
        }))
      this.buffer.setTriggers(triggers)
      this.triggersStale = false
    } catch (error) {
      console.warn('[TextExpansion] 触发词加载失败:', (error as Error).message)
    }
  }

  start(): void {
    if (this.started) return
    this.started = true
    // 应用退出时若剪贴板还原未到点，立即落定，避免片段文本永久留在用户剪贴板
    if (!this.quitHookInstalled) {
      this.quitHookInstalled = true
      app.on('will-quit', () => this.settlePendingRestore())
    }
    this.applyConfig(this.readConfig())
  }

  stop(): void {
    this.stopListening?.()
    this.stopListening = null
    this.started = false
  }

  /** 片段增删改后重建触发词缓存并重评估是否订阅全局键钩子 */
  invalidateTriggers(): void {
    this.triggersStale = true
    if (this.started) this.applyConfig(this.readConfig())
  }

  private applyConfig(config: ExpansionConfig): void {
    this.triggersStale = true
    this.loadTriggers()
    const shouldListen = config.enabled && this.buffer.hasTriggers()
    if (shouldListen && !this.stopListening) {
      this.stopListening = globalKeyHook.onKeydown((e) => this.onKeydown(e))
    } else if (!shouldListen && this.stopListening) {
      this.stopListening()
      this.stopListening = null
    }
  }

  getConfig(): ExpansionConfig {
    return this.readConfig()
  }

  getTriggerCount(): number {
    this.triggersStale = true
    this.loadTriggers()
    return this.triggerCountFromDb()
  }

  private triggerCountFromDb(): number {
    try {
      return snippetRepository
        .getSnippets({ isDeleted: false })
        .filter((s) => s.trigger && s.trigger.trim()).length
    } catch {
      return 0
    }
  }

  setConfig(patch: Partial<ExpansionConfig>): ExpansionConfig {
    const next = this.writeConfig(patch)
    if (this.started) this.applyConfig(next)
    return next
  }

  getStatus(): ExpansionStatus {
    this.loadTriggers()
    const linuxSupported = !isLinux() || hasLinuxX11Session()
    return {
      ...this.readConfig(),
      triggerCount: this.triggerCountFromDb(),
      hookAvailable: globalKeyHook.isAvailable(),
      listening: this.hasActiveListener() && globalKeyHook.isAvailable(),
      supported: (isWin() || isMac() || isLinux()) && linuxSupported
    }
  }

  /** 订阅状态（诊断/测试用） */
  hasActiveListener(): boolean {
    return this.stopListening !== null
  }

  async probe(timeoutMs = 4000): Promise<ExpansionProbeResult> {
    const result = await probeGlobalKeys(timeoutMs)
    return { ...result, hookAvailable: globalKeyHook.isAvailable() }
  }

  private onKeydown(e: GlobalKeyEvent): void {
    // Ctrl/Alt/Meta 组合键是快捷键而非打字：视为上下文切换清空缓冲
    if (e.ctrlKey || e.metaKey || e.altKey) {
      this.buffer.reset()
      return
    }
    this.loadTriggers()
    const hit = this.buffer.feed(e.keycode, e.shiftKey)
    if (!hit) return
    if (this.expanding) return
    if (hasFocusedFrondWindow(BrowserWindow.getAllWindows())) {
      this.buffer.reset()
      return
    }
    void this.expand(hit)
  }

  private async expand(hit: ExpansionHit): Promise<void> {
    if (!hit.text) return
    this.expanding = true
    try {
      // 上一轮还原未到点时立即执行，保证读到的是用户真实剪贴板
      this.settlePendingRestore()
      this.expansionClipboardText = null
      const previousClipboard = await captureClipboardSnapshot()

      let expandedText = hit.text
      const dynamicParams = extractDynamicParams(hit.text)
      if (dynamicParams.length > 0 && process.platform === 'darwin') {
        const values: Record<string, string> = {}
        let cancelled = false
        for (const param of dynamicParams) {
          const result = await showInputBox({
            title: '片段参数',
            message: `请输入「${param}」的值：`,
            default: ''
          })
          if (result === null) {
            cancelled = true
            break
          }
          values[param] = result
        }
        if (cancelled) return
        expandedText = applyDynamicParams(hit.text, values)
      }

      const renderedExpansion = await renderTemplate(expandedText)
      const rendered = renderedExpansion.text
      const isRich = hit.contentType === 'rich'
      const payload = rendered + hit.trailing
      const leftArrows =
        renderedExpansion.cursorIndex === null
          ? 0
          : Math.max(0, [...payload].length - renderedExpansion.cursorIndex)
      const backspaces = hit.trigger.length + 1

      if (!isRich && isDirectTypable(payload)) {
        await executePlan(buildBackspaceTextPlan(process.platform, backspaces, payload))
        if (leftArrows > 0) {
          await executePlan(buildLeftArrowPlan(process.platform, leftArrows))
        }
      } else {
        const textPayload = isRich ? htmlToPlainText(rendered) + hit.trailing : payload
        if (isRich) {
          await clipboard.write([
            new ClipboardItem({ 'text/plain': textPayload, 'text/html': rendered })
          ])
        } else {
          await clipboard.writeText(textPayload)
        }
        markInternalClipboardWrite()
        this.expansionClipboardText = textPayload
        await executePlan(buildBackspacePastePlan(process.platform, backspaces))
        this.scheduleClipboardRestore(previousClipboard)
        if (leftArrows > 0) {
          await executePlan(buildLeftArrowPlan(process.platform, leftArrows))
        }
      }
      if (this.readConfig().soundOn) playExpansionSound()
    } catch (error) {
      console.error('[TextExpansion] 扩展失败（检查辅助功能授权）:', (error as Error).message)
    } finally {
      setTimeout(() => {
        this.expanding = false
      }, 200)
    }
  }

  private scheduleClipboardRestore(snapshot: ClipboardSnapshot): void {
    const writeBack = (): void => {
      void (async () => {
        // 600ms 窗口期内用户可能已复制新内容：仅当剪贴板仍是片段文本时才还原
        if (this.expansionClipboardText != null) {
          let current: string | null = null
          try {
            current = await clipboard.readText()
          } catch {
            current = null
          }
          if (current === null || current !== this.expansionClipboardText) return
        }
        try {
          await restoreClipboardSnapshot(snapshot)
          markInternalClipboardWrite()
        } catch (e) {
          log.warn('text-expansion', '剪贴板还原失败', e)
        }
      })()
    }
    const timer = setTimeout(() => {
      this.pendingRestore = null
      writeBack()
    }, CLIPBOARD_RESTORE_DELAY_MS)
    this.pendingRestore = () => {
      clearTimeout(timer)
      this.pendingRestore = null
      writeBack()
    }
  }

  private settlePendingRestore(): void {
    const restore = this.pendingRestore
    this.pendingRestore = null
    restore?.()
  }

  /** 仅测试用：在当前触发词上喂入按键并返回命中 */
  feedForTest(keycode: number, shift: boolean, now?: number): ExpansionHit | null {
    this.loadTriggers()
    return this.buffer.feed(keycode, shift, now)
  }

  /** 仅测试用：重置缓冲 */
  resetBufferForTest(): void {
    this.buffer.reset()
  }
}

export const textExpansion = new TextExpansionService()
