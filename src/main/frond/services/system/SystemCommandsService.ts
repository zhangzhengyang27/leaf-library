import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  MAC_MEDIA_KEYCODES,
  isSupportedSystemCommand,
  mediaKeyData1,
  systemCommandIdsForPlatform,
  volumePercentOf
} from '@shared/frond/systemCommands'
import { runPowerShell } from './powershell'
import { emptyTrash } from './TrashService'

/**
 * 三平台系统命令执行端（锁屏/睡眠/屏保/重启/关机/清空回收站/静音切换/显示桌面/
 * 媒体控制/音量五档）。所有命令走 execFile 参数数组，不经过 shell 字符串拼接；
 * 平台工具缺失（如 Linux 的 pactl/playerctl/xdotool）返回可操作的明确错误。
 */
const execFileAsync = promisify(execFile)

export interface SystemCommandResult {
  ok: boolean
  error?: string
}

interface ExecResult {
  ok: boolean
  stdout: string
  stderr: string
  code: string
}

async function execCmd(file: string, args: string[], timeoutMs = 8000): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    })
    return { ok: true, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: '' }
  } catch (err) {
    const e = err as { stderr?: string; message?: string; code?: string | number }
    return {
      ok: false,
      stdout: '',
      stderr: String(e.stderr || e.message || 'command failed').slice(0, 300),
      code: e.code === undefined ? '' : String(e.code)
    }
  }
}

function toResult(r: ExecResult, hint?: string): SystemCommandResult {
  if (r.ok) return { ok: true }
  return { ok: false, error: hint ?? (r.stderr || '命令执行失败') }
}

function missingToolError(r: ExecResult, file: string): string {
  if (r.code === 'ENOENT' || /ENOENT|not found/i.test(r.stderr)) {
    return `未找到命令 ${file}，请先安装后再试`
  }
  return r.stderr || '命令执行失败'
}

async function firstOk(toolDirs: Array<[string, string[]]>): Promise<SystemCommandResult> {
  let last: { file: string; r: ExecResult } | null = null
  for (const [file, args] of toolDirs) {
    const r = await execCmd(file, args)
    if (r.ok) return { ok: true }
    last = { file, r }
  }
  if (!last) return { ok: false, error: '命令执行失败' }
  return { ok: false, error: missingToolError(last.r, last.file) }
}

async function emptyTrashCommand(): Promise<SystemCommandResult> {
  try {
    const ok = await emptyTrash()
    return ok ? { ok: true } : { ok: false, error: '清空回收站失败' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function runPs(script: string, timeoutMs = 8000): Promise<SystemCommandResult> {
  try {
    await runPowerShell(script, timeoutMs)
    return { ok: true }
  } catch (err) {
    const e = err as { stderr?: string; message?: string }
    return {
      ok: false,
      error: String(e.stderr || e.message || 'PowerShell 执行失败').slice(0, 300)
    }
  }
}

// ── macOS ──

function osascriptHint(stderr: string): string {
  if (/assistive|accessib|not allowed/i.test(stderr)) {
    return '需要辅助功能权限：系统设置 → 隐私与安全性 → 辅助功能，勾选本应用后重试'
  }
  if (/not authorized|-1743|errAEEventNotPermitted/i.test(stderr)) {
    return '需要自动化权限：系统设置 → 隐私与安全性 → 自动化，允许本应用控制系统事件 / Finder'
  }
  return stderr || '命令执行失败'
}

async function osascript(args: string[], timeoutMs = 6000): Promise<SystemCommandResult> {
  const r = await execCmd('/usr/bin/osascript', args, timeoutMs)
  return toResult(r, r.ok ? undefined : osascriptHint(r.stderr))
}

function macMediaKeyScript(keycode: number): string {
  const down = mediaKeyData1(keycode, true)
  const up = mediaKeyData1(keycode, false)
  return `ObjC.import("CoreGraphics")
const ev = $.CGEventCreateMouseEvent($(), $.kCGEventLeftMouseDown, $.CGPointMake(0, 0), $.kCGMouseButtonLeft)
$.CGEventSetType(ev, 14)
$.CGEventSetIntegerValueField(ev, 7, 8)
$.CGEventSetIntegerValueField(ev, 9, ${down})
$.CGEventSetIntegerValueField(ev, 10, -1)
$.CGEventPost(0, ev)
$.CGEventSetIntegerValueField(ev, 9, ${up})
$.CGEventPost(0, ev)`
}

async function macMediaControl(
  action: 'playPause' | 'nextTrack' | 'previousTrack'
): Promise<SystemCommandResult> {
  const keycode = MAC_MEDIA_KEYCODES[action]
  const posted = await execCmd(
    '/usr/bin/osascript',
    ['-l', 'JavaScript', '-e', macMediaKeyScript(keycode)],
    4000
  )
  if (posted.ok) return { ok: true }
  const verb =
    action === 'playPause' ? 'playpause' : action === 'nextTrack' ? 'next track' : 'previous track'
  for (const player of ['Music', 'Spotify']) {
    const probe = await execCmd('/usr/bin/osascript', [
      '-e',
      `if application "${player}" is running then\n  tell application "${player}" to ${verb}\n  return 1\nend if\nreturn 0`
    ])
    if (probe.ok && probe.stdout.trim() === '1') return { ok: true }
  }
  return { ok: false, error: osascriptHint(posted.stderr) }
}

async function runMacCommand(id: string): Promise<SystemCommandResult> {
  switch (id) {
    case 'system.lock':
      return osascript([
        '-e',
        'tell application "System Events" to keystroke "q" using {command down, control down}'
      ])
    case 'system.sleep':
      return toResult(await execCmd('/usr/bin/pmset', ['sleepnow']))
    case 'system.screensaver':
      return toResult(await execCmd('/usr/bin/open', ['-a', 'ScreenSaverEngine']))
    case 'system.restart':
      return osascript(['-e', 'tell application "System Events" to restart'])
    case 'system.shutdown':
      return osascript(['-e', 'tell application "System Events" to shut down'])
    case 'system.emptyTrash':
      return emptyTrashCommand()
    case 'system.muteToggle':
      return osascript([
        '-e',
        'set o to output volume of (get volume settings)',
        '-e',
        'if o > 0 then set volume output volume 0 else set volume output volume 50',
        '-e',
        'set volume output muted (not output muted of (get volume settings))'
      ])
    case 'system.showDesktop':
      return osascript([
        '-e',
        'tell application "System Events" to key code 103 using {function down, command down}'
      ])
    case 'system.playPause':
    case 'system.nextTrack':
    case 'system.previousTrack':
      return macMediaControl(
        id === 'system.playPause'
          ? 'playPause'
          : id === 'system.nextTrack'
            ? 'nextTrack'
            : 'previousTrack'
      )
    default: {
      const pct = volumePercentOf(id)
      if (pct !== null) {
        return osascript(['-e', `set volume output volume ${pct}`])
      }
      return { ok: false, error: `不支持的系统命令：${id}` }
    }
  }
}

// ── Windows ──

const WIN_MEDIA_VK: Record<string, number> = {
  'system.playPause': 0xb3,
  'system.nextTrack': 0xb0,
  'system.previousTrack': 0xb1
}

function winMediaKeyScript(vk: number): string {
  return `Add-Type @'
using System;
using System.Runtime.InteropServices;
public class LeafMediaKey {
  [DllImport("user32.dll")]
  public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@
[LeafMediaKey]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 30
[LeafMediaKey]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero)`
}

function winSetVolumeScript(pct: number): string {
  return `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int dataFlow, int stateMask, IntPtr devices);
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, out IAudioEndpointVolume iface);
}

[Guid("5CDF2C82-F84B-441E-8A9A-F10AA9F3E1F9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr notify);
  int UnregisterControlChangeNotify(IntPtr notify);
  int GetChannelCount(out uint count);
  int SetMasterVolumeLevel(float level, Guid ctx);
  int SetMasterVolumeLevelScalar(float level, Guid ctx);
  int GetMasterVolumeLevel(out float level);
  int GetMasterVolumeLevelScalar(out float level);
  int SetChannelVolumeLevel(int idx, float level, Guid ctx);
  int SetChannelVolumeLevelScalar(int idx, float level, Guid ctx);
  int GetChannelVolumeLevel(int idx, out float level);
  int GetChannelVolumeLevelScalar(int idx, out float level);
  int SetMute(bool mute, Guid ctx);
  int GetMute(out bool mute);
}

public static class LeafVolume {
  public static void Set(int pct) {
    var en = (IMMDeviceEnumerator)(object)new MMDeviceEnumeratorComObject();
    IMMDevice dev;
    en.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = typeof(IAudioEndpointVolume).GUID;
    IAudioEndpointVolume vol;
    dev.Activate(ref iid, 1, IntPtr.Zero, out vol);
    vol.SetMasterVolumeLevelScalar(pct / 100f, Guid.Empty);
  }
}
'@
[LeafVolume]::Set(${pct})`
}

async function runWindowsCommand(id: string): Promise<SystemCommandResult> {
  switch (id) {
    case 'system.lock':
    case 'system.screensaver':
      return toResult(await execCmd('rundll32.exe', ['user32.dll,LockWorkStation']))
    case 'system.sleep':
      return runPs(
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"
      )
    case 'system.restart':
      return toResult(await execCmd('shutdown.exe', ['/r', '/t', '0']))
    case 'system.shutdown':
      return toResult(await execCmd('shutdown.exe', ['/s', '/t', '0']))
    case 'system.emptyTrash':
      return emptyTrashCommand()
    case 'system.muteToggle':
      return runPs('(New-Object -ComObject WScript.Shell).SendKeys([char]173)')
    case 'system.showDesktop':
      return runPs('(New-Object -ComObject Shell.Application).ToggleDesktop()')
    case 'system.playPause':
    case 'system.nextTrack':
    case 'system.previousTrack': {
      const vk = WIN_MEDIA_VK[id]
      if (vk === undefined) return { ok: false, error: `不支持的系统命令：${id}` }
      return runPs(winMediaKeyScript(vk))
    }
    default: {
      const pct = volumePercentOf(id)
      if (pct === null) return { ok: false, error: `不支持的系统命令：${id}` }
      return runPs(winSetVolumeScript(pct), 12000)
    }
  }
}

// ── Linux ──

async function runLinuxCommand(id: string): Promise<SystemCommandResult> {
  switch (id) {
    case 'system.lock':
      return firstOk([
        ['loginctl', ['lock-session']],
        ['xdg-screensaver', ['lock']]
      ])
    case 'system.sleep':
      return toResult(await execCmd('systemctl', ['suspend']))
    case 'system.screensaver':
      return firstOk([
        ['xdg-screensaver', ['activate']],
        ['loginctl', ['lock-session']]
      ])
    case 'system.restart':
      return toResult(await execCmd('systemctl', ['reboot']))
    case 'system.shutdown':
      return toResult(await execCmd('systemctl', ['poweroff']))
    case 'system.emptyTrash':
      return emptyTrashCommand()
    case 'system.muteToggle':
      return firstOk([
        ['pactl', ['set-sink-mute', '@DEFAULT_SINK@', 'toggle']],
        ['amixer', ['-q', '-D', 'pulse', 'sset', 'Master', 'toggle']]
      ])
    case 'system.showDesktop': {
      const r = await execCmd('xdotool', ['key', 'super+d'])
      return toResult(r, r.ok ? undefined : missingToolError(r, 'xdotool'))
    }
    case 'system.playPause':
      return firstOk([['playerctl', ['play-pause']]])
    case 'system.nextTrack':
      return firstOk([['playerctl', ['next']]])
    case 'system.previousTrack':
      return firstOk([['playerctl', ['previous']]])
    default: {
      const pct = volumePercentOf(id)
      if (pct === null) return { ok: false, error: `不支持的系统命令：${id}` }
      return firstOk([
        ['pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${pct}%`]],
        ['amixer', ['-q', '-D', 'pulse', 'sset', 'Master', `${pct}%`]]
      ])
    }
  }
}

/** 当前平台支持的系统命令 id（未知平台返回空数组） */
export function getSystemCommandIds(): string[] {
  return systemCommandIdsForPlatform(process.platform)
}

export async function runSystemCommand(id: string): Promise<SystemCommandResult> {
  if (typeof id !== 'string' || !isSupportedSystemCommand(id, process.platform)) {
    return { ok: false, error: `不支持的系统命令：${String(id)}` }
  }
  switch (process.platform) {
    case 'darwin':
      return runMacCommand(id)
    case 'win32':
      return runWindowsCommand(id)
    case 'linux':
      return runLinuxCommand(id)
    default:
      return { ok: false, error: '当前平台暂不支持该系统命令' }
  }
}
