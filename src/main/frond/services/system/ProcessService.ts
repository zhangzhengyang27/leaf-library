/**
 * Leaf × Frond · 进程管理服务
 *
 * - Windows：Get-Process + Win32_PerfFormattedData_PerfProc_Process 计算 CPU/内存占比
 * - macOS / Linux：ps 统一定宽输出解析，按 CPU 降序
 * - 结束进程：先重新拉取列表确认目标存在，再走 protected 判定（自身/核心系统进程 fail-closed），
 *   最后 process.kill(pid, 'SIGKILL')；不提供批量/按名杀进程，避免误伤。
 */
import { execFile } from 'node:child_process'
import { dirname } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { isMac, isWin } from '../../../utils/platform'
import {
  isProtectedProcess,
  parsePsOutput,
  parseWindowsProcessJson,
  type ProcessInfo,
  type ProcessKillResult
} from '@shared/frond/systemTools'
import { runPowerShell } from './powershell'

const execFileAsync = promisify(execFile)

const WINDOWS_PROCESS_SCRIPT = `
$cores = [Environment]::ProcessorCount
if ($cores -lt 1) { $cores = 1 }
$totalMem = (Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue).TotalPhysicalMemory
if (-not $totalMem) { $totalMem = 1 }
$perf = @{}
Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -ErrorAction SilentlyContinue | ForEach-Object {
  $perf[[int]$_.IDProcess] = [double]$_.PercentProcessorTime
}
$rows = Get-Process | ForEach-Object {
  $path = $null
  try { $path = $_.Path } catch {}
  $p = 0.0
  if ($perf.ContainsKey([int]$_.Id)) { $p = [double]$perf[[int]$_.Id] }
  $cpu = [math]::Round([math]::Min(100, ($p / $cores)), 1)
  $mem = [math]::Round((($_.WorkingSet64 / $totalMem) * 100), 1)
  $cmd = $_.ProcessName
  if ($path) { $cmd = $path }
  [pscustomobject]@{ pid = [int]$_.Id; cpu = $cpu; mem = $mem; command = $cmd; displayName = $_.ProcessName }
}
@($rows | Sort-Object cpu -Descending | Select-Object -First 300) | ConvertTo-Json -Compress -Depth 3
`

function ownExecDir(): string {
  try {
    return dirname(app.getPath('exe'))
  } catch {
    return ''
  }
}

export async function listProcesses(): Promise<ProcessInfo[]> {
  let rows: ProcessInfo[] = []
  if (isWin()) {
    const out = await runPowerShell(WINDOWS_PROCESS_SCRIPT, 12_000)
    rows = parseWindowsProcessJson(out)
  } else {
    try {
      const args = isMac() ? ['-axo', 'pid=,pcpu=,pmem=,comm='] : ['-eo', 'pid=,pcpu=,pmem=,comm=']
      const { stdout } = await execFileAsync('ps', args, {
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C' }
      })
      rows = parsePsOutput(String(stdout)).slice(0, 300)
    } catch {
      rows = []
    }
  }
  const execDir = ownExecDir()
  return rows.map((row) => ({
    ...row,
    protected: isProtectedProcess(row, process.pid, execDir)
  }))
}

export async function killProcess(pid: number): Promise<ProcessKillResult> {
  if (!Number.isInteger(pid) || pid <= 1) return { success: false, error: '无效的进程号' }
  const rows = await listProcesses()
  const target = rows.find((row) => row.pid === pid)
  if (!target) return { success: false, error: '进程不存在或已退出' }
  if (target.protected || isProtectedProcess(target, process.pid, ownExecDir())) {
    return { success: false, error: '该进程为系统关键进程或 Leaf 自身，已拒绝结束' }
  }
  try {
    process.kill(pid, 'SIGKILL')
    return { success: true }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { success: false, error: `结束进程失败：${msg}` }
  }
}
