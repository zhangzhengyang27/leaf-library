/**
 * Leaf × Frond · 回收站服务（三平台）
 *
 * - macOS：~/.Trash（恢复放到桌面；containment 校验后 rename/rm）
 * - Linux：freedesktop.org Trash 规范（$XDG_DATA_HOME/Trash/{files,info}，恢复回 .trashinfo 记录的原路径）
 * - Windows：Shell.Application NameSpace(10) 枚举回收站；恢复/删除通过本地化 Shell Verb 调用，
 *   清空用 Clear-RecycleBin；仅允许操作当前确实位于回收站中的条目（由 Shell 命名空间按 path 匹配）
 */
import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import { isMac, isLinux, isWin } from '../../../utils/platform'
import { parseTrashInfo, type TrashItem } from '@shared/frond/systemTools'
import { runPowerShell } from './powershell'

const execFileAsync = promisify(execFile)

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function parseWindowsTrashJson(json: string): TrashItem[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json.trim() || '[]')
  } catch {
    return []
  }
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
  const items: TrashItem[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const name = typeof r.name === 'string' ? r.name : ''
    const itemPath = typeof r.path === 'string' ? r.path : ''
    if (!name || !itemPath) continue
    const deletedAt = Number(r.deletedAt)
    items.push({
      name,
      path: itemPath,
      size: Number.isFinite(Number(r.size)) ? Math.max(0, Number(r.size)) : 0,
      type: r.type === 'folder' ? 'folder' : 'file',
      ...(Number.isFinite(deletedAt) && deletedAt > 0 ? { deletedAt } : {})
    })
  }
  return items.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

const WINDOWS_LIST_SCRIPT = `
$sh = New-Object -ComObject Shell.Application
$rb = $sh.NameSpace(10)
$rows = @()
if ($rb) {
  foreach ($i in @($rb.Items())) {
    $size = 0
    try { $size = [long]$i.Size } catch {}
    $type = 'file'
    try { if ($i.IsFolder) { $type = 'folder' } } catch {}
    $deleted = 0
    try {
      $d = $i.ExtendedProperty('System.Recycle.DateDeleted')
      if ($d -is [datetime]) { $deleted = [long]([DateTimeOffset]$d).ToUnixTimeMilliseconds() }
    } catch {}
    $rows += [pscustomobject]@{ name = [string]$i.Name; path = [string]$i.Path; size = $size; type = $type; deletedAt = $deleted }
  }
}
@($rows) | ConvertTo-Json -Compress -Depth 3
`

async function listTrashWindows(): Promise<TrashItem[]> {
  try {
    return parseWindowsTrashJson(await runPowerShell(WINDOWS_LIST_SCRIPT, 12_000))
  } catch {
    return []
  }
}

function windowsVerbScript(itemPath: string, verbPattern: string): string {
  const b64 = Buffer.from(itemPath, 'utf8').toString('base64')
  return `
$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))
$sh = New-Object -ComObject Shell.Application
$rb = $sh.NameSpace(10)
$item = $null
if ($rb) {
  foreach ($i in @($rb.Items())) {
    if ([string]$i.Path -eq $target) { $item = $i; break }
  }
}
if (-not $item) { Write-Output 'NOT_FOUND'; exit 0 }
$verb = $null
foreach ($v in @($item.Verbs())) {
  $n = [string]$v.Name
  if ($n -match '${verbPattern}') { $verb = $v; break }
}
if (-not $verb) { Write-Output 'NO_VERB'; exit 0 }
$verb.DoIt()
Start-Sleep -Milliseconds 250
Write-Output 'OK'
`
}

async function windowsVerb(itemPath: string, verbPattern: string): Promise<boolean> {
  try {
    const out = (await runPowerShell(windowsVerbScript(itemPath, verbPattern), 12_000)).trim()
    return out.endsWith('OK')
  } catch {
    return false
  }
}

/**
 * Windows 单个永久删除：不走 Shell Verb（会弹出资源管理器确认框阻塞后台），
 * 先确认目标仍位于回收站命名空间内，再按 Shell 返回的内部路径递归删除。
 */
async function windowsDeleteItem(itemPath: string): Promise<boolean> {
  const b64 = Buffer.from(itemPath, 'utf8').toString('base64')
  const script = `
$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))
$sh = New-Object -ComObject Shell.Application
$rb = $sh.NameSpace(10)
$item = $null
if ($rb) {
  foreach ($i in @($rb.Items())) {
    if ([string]$i.Path -eq $target) { $item = $i; break }
  }
}
if (-not $item) { Write-Output 'NOT_FOUND'; exit 0 }
$internal = [string]$item.Path
if (-not $internal) { Write-Output 'NO_PATH'; exit 0 }
Remove-Item -LiteralPath $internal -Recurse -Force -ErrorAction Stop
Write-Output 'OK'
`
  try {
    const out = (await runPowerShell(script, 15_000)).trim()
    return out.endsWith('OK')
  } catch {
    return false
  }
}

async function emptyTrashWindows(): Promise<boolean> {
  const script = `
try {
  Clear-RecycleBin -Force -Confirm:$false -ErrorAction Stop
  Write-Output 'OK'
} catch {
  $m = $_.Exception.Message
  if ($m -match '(?i)empty|为空|空') { Write-Output 'OK' } else { throw }
}
`
  try {
    const out = (await runPowerShell(script, 20_000)).trim()
    return out.endsWith('OK')
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// macOS
// ---------------------------------------------------------------------------

function macTrashPath(): string {
  return path.join(app.getPath('home'), '.Trash')
}

function isInsideDirSync(root: string, itemPath: string): boolean {
  if (typeof itemPath !== 'string' || itemPath.length === 0) return false
  try {
    const rootReal = realpathSync(root)
    const itemReal = realpathSync(itemPath)
    const rel = path.relative(rootReal, itemReal)
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
  } catch {
    return false
  }
}

async function listTrashMac(): Promise<TrashItem[]> {
  const trashPath = macTrashPath()
  let files: string[] = []
  try {
    files = await fs.readdir(trashPath)
  } catch {
    return []
  }
  const items: TrashItem[] = []
  for (const name of files) {
    if (name.startsWith('.')) continue
    const fullPath = path.join(trashPath, name)
    try {
      const stat = await fs.stat(fullPath)
      items.push({
        name,
        path: fullPath,
        size: stat.size,
        deletedAt: stat.birthtimeMs,
        type: stat.isDirectory() ? 'folder' : 'file'
      })
    } catch {
      /* 跳过无法访问的文件 */
    }
  }
  return items.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

async function uniqueDestPath(dir: string, name: string, suffixLabel: string): Promise<string> {
  let dest = path.join(dir, name)
  let counter = 1
  const ext = path.extname(name)
  const base = path.basename(name, ext)
  while (existsSync(dest)) {
    dest = path.join(dir, `${base} (${suffixLabel} ${counter})${ext}`)
    counter++
  }
  return dest
}

async function restoreMac(itemPath: string): Promise<boolean> {
  if (!isInsideDirSync(macTrashPath(), itemPath)) return false
  try {
    const name = path.basename(itemPath)
    const desktop = path.join(app.getPath('home'), 'Desktop')
    const dest = await uniqueDestPath(desktop, name, '恢复')
    await fs.rename(itemPath, dest)
    return true
  } catch {
    return false
  }
}

async function emptyTrashMac(): Promise<boolean> {
  try {
    const trashPath = macTrashPath()
    const files = await fs.readdir(trashPath)
    for (const name of files) {
      if (name.startsWith('.')) continue
      try {
        await fs.rm(path.join(trashPath, name), { recursive: true, force: true })
      } catch {
        /* 单个失败继续清空其它条目 */
      }
    }
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Linux（freedesktop.org Trash 规范）
// ---------------------------------------------------------------------------

function linuxTrashRoot(): string {
  const dataHome = process.env['XDG_DATA_HOME'] || path.join(app.getPath('home'), '.local', 'share')
  return path.join(dataHome, 'Trash')
}

function linuxDirs(): { root: string; files: string; info: string } {
  const root = linuxTrashRoot()
  return { root, files: path.join(root, 'files'), info: path.join(root, 'info') }
}

async function readLinuxTrashInfo(name: string): Promise<ReturnType<typeof parseTrashInfo>> {
  try {
    const raw = await fs.readFile(path.join(linuxDirs().info, `${name}.trashinfo`), 'utf8')
    return parseTrashInfo(raw)
  } catch {
    return null
  }
}

async function listTrashLinux(): Promise<TrashItem[]> {
  const dirs = linuxDirs()
  let names: string[] = []
  try {
    names = await fs.readdir(dirs.files)
  } catch {
    return []
  }
  const items: TrashItem[] = []
  for (const name of names) {
    const fullPath = path.join(dirs.files, name)
    try {
      const stat = await fs.lstat(fullPath)
      const info = await readLinuxTrashInfo(name)
      items.push({
        name,
        path: fullPath,
        size: stat.size,
        ...(info?.deletedAt ? { deletedAt: info.deletedAt } : {}),
        type: stat.isDirectory() ? 'folder' : 'file'
      })
    } catch {
      /* 跳过不可访问条目 */
    }
  }
  return items.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

async function removeLinuxItem(name: string): Promise<void> {
  const dirs = linuxDirs()
  await fs.rm(path.join(dirs.files, name), { recursive: true, force: true })
  await fs.rm(path.join(dirs.info, `${name}.trashinfo`), { force: true })
}

async function restoreLinux(itemPath: string): Promise<boolean> {
  const dirs = linuxDirs()
  if (!isInsideDirSync(dirs.files, itemPath)) return false
  try {
    const name = path.basename(itemPath)
    const info = await readLinuxTrashInfo(name)
    const home = app.getPath('home')
    let targetDir: string
    let targetName = name
    let original = info?.originalPath ?? ''
    if (!original.startsWith('/') || original === '/' || path.basename(original) === '') {
      targetDir = path.join(home, 'Desktop')
      original = path.join(targetDir, name)
    } else {
      targetDir = path.dirname(original)
      targetName = path.basename(original)
    }
    await fs.mkdir(targetDir, { recursive: true })
    const dest = await uniqueDestPath(targetDir, targetName, '恢复')
    try {
      await fs.rename(itemPath, dest)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EXDEV') throw error
      await fs.cp(itemPath, dest, { recursive: true })
      await fs.rm(itemPath, { recursive: true, force: true })
    }
    await fs.rm(path.join(dirs.info, `${name}.trashinfo`), { force: true })
    return true
  } catch {
    return false
  }
}

async function emptyTrashLinux(): Promise<boolean> {
  const dirs = linuxDirs()
  let ok = true
  for (const [dir, suffix] of [
    [dirs.files, ''],
    [dirs.info, '.trashinfo']
  ] as const) {
    let names: string[] = []
    try {
      names = await fs.readdir(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!name.endsWith(suffix)) continue
      try {
        await fs.rm(path.join(dir, name), { recursive: true, force: true })
      } catch {
        ok = false
      }
    }
  }
  return ok
}

// ---------------------------------------------------------------------------
// 对外统一接口
// ---------------------------------------------------------------------------

export async function listTrash(): Promise<TrashItem[]> {
  if (isWin()) return listTrashWindows()
  if (isMac()) return listTrashMac()
  if (isLinux()) return listTrashLinux()
  return []
}

export async function emptyTrash(): Promise<boolean> {
  if (isWin()) return emptyTrashWindows()
  if (isMac()) return emptyTrashMac()
  if (isLinux()) return emptyTrashLinux()
  return false
}

export async function restoreTrashItem(itemPath: string): Promise<boolean> {
  if (typeof itemPath !== 'string' || !itemPath) return false
  if (isWin()) {
    return windowsVerb(itemPath, '(?i)restore|还原|復原|復元|wiederherstellen|restaurer')
  }
  if (isMac()) return restoreMac(itemPath)
  if (isLinux()) return restoreLinux(itemPath)
  return false
}

export async function deleteTrashItem(itemPath: string): Promise<boolean> {
  if (typeof itemPath !== 'string' || !itemPath) return false
  if (isWin()) return windowsDeleteItem(itemPath)
  if (isMac()) {
    if (!isInsideDirSync(macTrashPath(), itemPath)) return false
    try {
      await fs.rm(itemPath, { recursive: true, force: true })
      return true
    } catch {
      return false
    }
  }
  if (isLinux()) {
    const dirs = linuxDirs()
    if (!isInsideDirSync(dirs.files, itemPath)) return false
    try {
      await removeLinuxItem(path.basename(itemPath))
      return true
    } catch {
      return false
    }
  }
  return false
}

export async function openTrash(): Promise<boolean> {
  let target = ''
  if (isWin()) {
    target = 'shell:RecycleBinFolder'
    try {
      await execFileAsync('explorer.exe', [target], { timeout: 3000 })
      return true
    } catch {
      // explorer 打开成功也可能返回非 0，交给 shell.openExternal 兜底
      try {
        await shell.openExternal(target)
        return true
      } catch {
        return false
      }
    }
  }
  if (isMac()) target = macTrashPath()
  else if (isLinux()) {
    const dirs = linuxDirs()
    target = existsSync(dirs.files) ? dirs.files : dirs.root
  }
  if (!target) return false
  try {
    const err = await shell.openPath(target)
    return err === ''
  } catch {
    return false
  }
}
