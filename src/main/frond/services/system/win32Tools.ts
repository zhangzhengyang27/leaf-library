/**
 * Leaf × Frond · Windows 系统工具原生辅助（按需编译为临时控制台 exe）
 *
 * 覆盖窗口枚举/激活、前台窗口快照、经典 Win32 菜单枚举与命令触发。
 * 首次调用用 PowerShell Add-Type 编译为 `%TEMP%/leaf-win-tools-v3.exe`，
 * 之后直接 execFile（约 10–30ms），避免每次唤起 PowerShell 的 ~250ms 延迟。
 * 全部参数走 argv（不拼 shell），菜单标题以 Base64 UTF-8 传递避免控制台代码页问题。
 */
import { app } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { join } from 'node:path'

const execFileAsync = promisify(execFile)

const CSHARP_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

class LeafWinTools {
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr hWnd, bool altTab);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int value, int size);
  [DllImport("user32.dll")] static extern IntPtr GetMenu(IntPtr hWnd);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr hMenu);
  [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr hMenu, int pos);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr hMenu, uint item, StringBuilder sb, int max, uint flags);
  [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr hMenu, int pos);
  [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr hMenu, uint item, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

  const uint MF_BYPOSITION = 0x400;
  const uint WM_COMMAND = 0x111;

  static string B64(string s) {
    return Convert.ToBase64String(Encoding.UTF8.GetBytes(s ?? ""));
  }

  static string FromB64(string s) {
    try { return Encoding.UTF8.GetString(Convert.FromBase64String(s ?? "")); }
    catch { return ""; }
  }

  static string Clean(string s) {
    if (string.IsNullOrEmpty(s)) return "";
    int tab = s.IndexOf('\t');
    if (tab >= 0) s = s.Substring(0, tab);
    s = s.Replace("&", "");
    s = System.Text.RegularExpressions.Regex.Replace(s, "\\([A-Za-z0-9]\\)", "");
    s = s.Replace("\r", " ").Replace("\n", " ").Replace("\t", " ");
    return s.Trim();
  }

  static string WindowTitle(IntPtr h) {
    int len = GetWindowTextLength(h);
    if (len <= 0) return "";
    var sb = new StringBuilder(len + 1);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  static string ProcName(uint pid) {
    try { return Process.GetProcessById((int)pid).ProcessName; }
    catch { return ""; }
  }

  static bool Cloaked(IntPtr h) {
    try {
      int cloaked = 0;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0) return cloaked != 0;
    } catch {}
    return false;
  }

  static List<IntPtr> VisibleWindows() {
    var list = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      if (Cloaked(h)) return true;
      if (WindowTitle(h).Length == 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(h, out pid);
      if (pid == 0) return true;
      list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static void PrintWindow(IntPtr h) {
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    string title = WindowTitle(h);
    Console.WriteLine((int)pid + "\t" + B64(ProcName(pid)) + "\t" + B64(title) + "\t" + h.ToInt64());
  }

  static int CmdFg() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return 0;
    PrintWindow(h);
    return 0;
  }

  static int CmdWindows() {
    foreach (IntPtr h in VisibleWindows()) PrintWindow(h);
    return 0;
  }

  static int CmdActivate(string[] args) {
    if (args.Length < 4) return 2;
    int wantPid = int.Parse(args[1]);
    string wantTitle = FromB64(args[2]);
    int occurrence = Math.Max(1, int.Parse(args[3]));
    long handleValue = 0;
    if (args.Length >= 5) long.TryParse(args[4], out handleValue);
    IntPtr target = IntPtr.Zero;
    if (handleValue != 0) {
      IntPtr h = new IntPtr(handleValue);
      uint pid = 0;
      GetWindowThreadProcessId(h, out pid);
      if ((int)pid == wantPid && WindowTitle(h) == wantTitle) target = h;
    }
    if (target == IntPtr.Zero) {
      int matched = 0;
      foreach (IntPtr h in VisibleWindows()) {
        uint pid = 0;
        GetWindowThreadProcessId(h, out pid);
        if ((int)pid != wantPid) continue;
        if (WindowTitle(h) != wantTitle) continue;
        matched++;
        if (matched == occurrence) { target = h; break; }
      }
    }
    if (target == IntPtr.Zero) { Console.WriteLine("0"); return 0; }
    ShowWindow(target, 9);
    bool ok = SetForegroundWindow(target);
    BringWindowToTop(target);
    if (!ok) SwitchToThisWindow(target, true);
    Console.WriteLine("1");
    return 0;
  }

  static string MenuText(IntPtr menu, int pos) {
    var sb = new StringBuilder(512);
    GetMenuString(menu, (uint)pos, sb, sb.Capacity, MF_BYPOSITION);
    return Clean(sb.ToString());
  }

  static bool MenuDisabled(IntPtr menu, int pos) {
    uint state = GetMenuState(menu, (uint)pos, MF_BYPOSITION);
    return (state & 0x3) == 0x3 || (state & 0x800) != 0;
  }

  static void WalkMenu(IntPtr menu, List<string> prefix, int depth, string app, IntPtr hwnd, string wantTitle, List<string> wantSegments, ref int triggerCmd, ref bool found) {
    int count = GetMenuItemCount(menu);
    for (int i = 0; i < count; i++) {
      if (MenuDisabled(menu, i)) continue;
      string text = MenuText(menu, i);
      if (text.Length == 0 || text == "-") continue;
      IntPtr sub = GetSubMenu(menu, i);
      if (sub != IntPtr.Zero) {
        if (depth < 3) {
          prefix.Add(text);
          WalkMenu(sub, prefix, depth + 1, app, hwnd, wantTitle, wantSegments, ref triggerCmd, ref found);
          prefix.RemoveAt(prefix.Count - 1);
        }
        continue;
      }
      uint id = GetMenuItemID(menu, i);
      if (id == 0 || id == 0xFFFFFFFF) continue;
      if (wantTitle != null) {
        if (text == wantTitle && prefix.Count == wantSegments.Count) {
          bool same = true;
          for (int k = 0; k < prefix.Count; k++) {
            if (prefix[k] != wantSegments[k]) { same = false; break; }
          }
          if (same) { triggerCmd = (int)id; found = true; return; }
        }
      } else {
        var cols = new List<string>();
        cols.Add(app);
        cols.AddRange(prefix);
        cols.Add(text);
        Console.WriteLine(string.Join("\t", cols.ToArray()));
      }
    }
  }

  static int CmdMenus(string[] args) {
    if (args.Length < 2) return 2;
    long handleValue = long.Parse(args[1]);
    IntPtr h = new IntPtr(handleValue);
    if (h == IntPtr.Zero) return 0;
    IntPtr menu = GetMenu(h);
    if (menu == IntPtr.Zero) return 0;
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    string app = ProcName(pid);
    var prefix = new List<string>();
    int cmd = 0;
    bool found = false;
    WalkMenu(menu, prefix, 0, app, h, null, null, ref cmd, ref found);
    return 0;
  }

  static int CmdTrigger(string[] args) {
    if (args.Length < 4) return 2;
    long handleValue = long.Parse(args[1]);
    IntPtr h = new IntPtr(handleValue);
    string title = FromB64(args[2]);
    string segRaw = FromB64(args[3]);
    var segments = new List<string>();
    if (segRaw.Length > 0) segments.AddRange(segRaw.Split('\n'));
    IntPtr menu = GetMenu(h);
    if (menu == IntPtr.Zero) { Console.WriteLine("0"); return 0; }
    int cmd = 0;
    bool found = false;
    var prefix = new List<string>();
    WalkMenu(menu, prefix, 0, "", h, title, segments, ref cmd, ref found);
    if (!found || cmd == 0) { Console.WriteLine("0"); return 0; }
    PostMessage(h, WM_COMMAND, new IntPtr(cmd), IntPtr.Zero);
    Console.WriteLine("1");
    return 0;
  }

  static int Main(string[] args) {
    try {
      Console.OutputEncoding = new UTF8Encoding(false);
      string mode = args.Length > 0 ? args[0] : "";
      if (mode == "fg") return CmdFg();
      if (mode == "windows") return CmdWindows();
      if (mode == "activate") return CmdActivate(args);
      if (mode == "menus") return CmdMenus(args);
      if (mode == "trigger") return CmdTrigger(args);
      return 2;
    } catch (Exception e) {
      Console.Error.WriteLine(e.Message);
      return 1;
    }
  }
}
`

let cachedExe: string | null = null
let compiling: Promise<string> | null = null

function helperPath(): string {
  return join(app.getPath('temp'), 'leaf-win-tools-v3.exe')
}

function escapePsSingle(value: string): string {
  return value.replace(/'/g, "''")
}

async function compileHelper(): Promise<string> {
  const exe = helperPath()
  if (existsSync(exe)) return exe
  const sourceB64 = Buffer.from(CSHARP_SOURCE, 'utf8').toString('base64')
  const script = [
    "$ErrorActionPreference='Stop'",
    `$code=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${sourceB64}'))`,
    `Add-Type -TypeDefinition $code -Language CSharp -OutputAssembly '${escapePsSingle(exe)}' -OutputType ConsoleApplication`
  ].join(';')
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    timeout: 30_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024
  })
  if (!existsSync(exe)) throw new Error('Windows 系统工具辅助程序编译失败')
  return exe
}

export async function ensureWinTools(): Promise<string> {
  if (cachedExe && existsSync(cachedExe)) return cachedExe
  if (!compiling) {
    compiling = compileHelper()
      .then((exe) => {
        cachedExe = exe
        return exe
      })
      .finally(() => {
        compiling = null
      })
  }
  return compiling
}

export async function runWinTools(args: string[], timeoutMs = 8000): Promise<string> {
  const exe = await ensureWinTools()
  const { stdout } = await execFileAsync(exe, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8'
  })
  return String(stdout)
}

/** 供单测/探针验证辅助 exe 是否可编译（不抛错） */
export async function getWinToolsStatus(): Promise<{ ok: boolean; path: string; error?: string }> {
  try {
    const exe = await ensureWinTools()
    return { ok: true, path: exe }
  } catch (error) {
    return {
      ok: false,
      path: helperPath(),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
