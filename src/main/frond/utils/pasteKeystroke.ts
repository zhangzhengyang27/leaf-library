/**
 * Frond · 向前台应用注入粘贴键（⌘V / Ctrl+V）
 *
 * 供剪贴板历史「粘贴直达」使用：调用方先把内容写好剪贴板并收起自己的窗口
 * （焦点回落到目标应用），延迟 PASTE_DELAY_MS 后注入粘贴键。
 * - Windows：PowerShell SendKeys（windowsHide，避免闪黑框）
 * - macOS：osascript System Events（需辅助功能授权）
 * - Linux：xdotool key --clearmodifiers ctrl+v（需 xdotool）
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runPowerShell } from '../services/system/powershell'

const execFileAsync = promisify(execFile)

/** 收起窗口后等焦点落定的延迟 */
export const PASTE_DELAY_MS = 180

/** 文本扩展直敲判定：短文本且仅含 US 可打印字符与 TAB/换行（否则走剪贴板粘贴） */
export function isDirectTypable(text: string): boolean {
  if (text.length === 0 || text.length > 500) return false
  return /^[\t\n\r\x20-\x7E]*$/.test(text)
}

export type PastePlan =
  { tool: 'powershell'; script: string } | { tool: 'exec'; command: string; args: string[] }

/** 纯函数：按平台生成粘贴键注入计划（便于单测三平台分支） */
export function buildPastePlan(platform: NodeJS.Platform): PastePlan {
  if (platform === 'win32') {
    return {
      tool: 'powershell',
      script:
        "Add-Type -AssemblyName System.Windows.Forms\n[System.Windows.Forms.SendKeys]::SendWait('^v')"
    }
  }
  if (platform === 'darwin') {
    return {
      tool: 'exec',
      command: 'osascript',
      args: ['-e', 'tell application "System Events" to keystroke "v" using command down']
    }
  }
  if (platform === 'linux') {
    return { tool: 'exec', command: 'xdotool', args: ['key', '--clearmodifiers', 'ctrl+v'] }
  }
  throw new Error(`当前平台不支持粘贴注入：${platform}`)
}

/** 向当前前台应用注入一次粘贴键；失败抛错（调用方决定提示策略） */
export async function pasteToActiveApp(
  platform: NodeJS.Platform = process.platform
): Promise<void> {
  const plan = buildPastePlan(platform)
  if (plan.tool === 'powershell') {
    await runPowerShell(plan.script, 5000)
    return
  }
  await execFileAsync(plan.command, plan.args, { timeout: 5000 })
}
