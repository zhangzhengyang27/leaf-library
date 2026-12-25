import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** 统一 PowerShell 执行：强制 UTF-8 输出、无交互、带超时与输出上限 */
export async function runPowerShell(script: string, timeoutMs = 10_000): Promise<string> {
  const wrapped = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    "$ErrorActionPreference='Stop'",
    script
  ].join('\n')
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', wrapped],
    {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8'
    }
  )
  return String(stdout)
}
