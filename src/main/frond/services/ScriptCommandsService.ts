/**
 * Leaf × Frond · 脚本命令目录（对齐 Raycast Script Commands 的本地子集）
 *
 * 约定目录：userData/scripts/ 平铺 .sh / .ps1 文件；文件名（去扩展）为标题，
 * 首个注释行为描述。首次创建放一个示例脚本（Windows 为 example.ps1，其余 example.sh）。
 *
 * 执行：Windows 用 PowerShell -File；mac/linux 有执行位直接跑，无执行位或 ENOEXEC
 * 回落 `sh <file>`。30s 超时强杀，输出截断 8KB。id 即文件名，做 basename + 目录包含校验。
 */
import { app, shell } from 'electron'
import { execFile } from 'child_process'
import { join, resolve, basename, sep } from 'path'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { promisify } from 'util'
import { log } from '../services/LogService'

const execFileAsync = promisify(execFile)

const SCRIPT_TIMEOUT_MS = 30_000
const MAX_OUTPUT_BYTES = 8 * 1024
const MAX_SCRIPT_BYTES = 64 * 1024
const SCRIPT_EXTENSIONS = new Set(['.sh', '.ps1'])

export interface ScriptCommandInfo {
  id: string
  name: string
  description: string
  path: string
  mtimeMs: number
}

export function scriptsDir(): string {
  return join(app.getPath('userData'), 'scripts')
}

const EXAMPLE_SH = [
  '#!/bin/sh',
  '# Leaf 示例脚本：修改我，或把任意 .sh / .ps1 放进本目录',
  'echo "Hello from Leaf scripts"',
  ''
].join('\n')

const EXAMPLE_PS1 = [
  '# Leaf 示例脚本：修改我，或把任意 .sh / .ps1 放进本目录',
  'Write-Output "Hello from Leaf scripts"',
  ''
].join('\n')

export function ensureScriptsDir(): { dir: string; created: boolean } {
  const dir = scriptsDir()
  if (existsSync(dir)) return { dir, created: false }
  mkdirSync(dir, { recursive: true })
  try {
    if (process.platform === 'win32') {
      writeFileSync(join(dir, 'example.ps1'), EXAMPLE_PS1, 'utf-8')
    } else {
      writeFileSync(join(dir, 'example.sh'), EXAMPLE_SH, { mode: 0o755 })
    }
  } catch (e) {
    log.warn('script-commands', '示例脚本写入失败', e)
  }
  return { dir, created: true }
}

export function extractScriptDescription(content: string): string {
  for (const rawLine of content.slice(0, 2048).split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#!')) continue
    if (line.startsWith('#')) return line.replace(/^#+\s*/, '').slice(0, 120)
    break
  }
  return ''
}

function readDescription(file: string): string {
  try {
    return extractScriptDescription(readFileSync(file, 'utf-8'))
  } catch {
    return ''
  }
}

export function listScriptCommands(): ScriptCommandInfo[] {
  const dir = scriptsDir()
  if (!existsSync(dir)) return []
  const out: ScriptCommandInfo[] = []
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue
      const dot = name.lastIndexOf('.')
      if (dot < 0) continue
      const ext = name.slice(dot).toLowerCase()
      if (!SCRIPT_EXTENSIONS.has(ext)) continue
      const full = join(dir, name)
      let st: import('fs').Stats
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (!st.isFile() || st.size > MAX_SCRIPT_BYTES) continue
      out.push({
        id: name,
        name: name.slice(0, -ext.length),
        description: readDescription(full),
        path: full,
        mtimeMs: st.mtimeMs
      })
    }
  } catch (e) {
    log.warn('script-commands', '扫描脚本目录失败', e)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

export function resolveScriptPath(id: string): string | null {
  if (typeof id !== 'string' || !id) return null
  if (basename(id) !== id || id.startsWith('.')) return null
  const dir = resolve(scriptsDir())
  const target = resolve(dir, id)
  if (target !== dir && !target.startsWith(dir + sep)) return null
  const dot = id.lastIndexOf('.')
  if (dot < 0) return null
  const ext = id.slice(dot).toLowerCase()
  if (!SCRIPT_EXTENSIONS.has(ext)) return null
  return existsSync(target) ? target : null
}

export interface ScriptRunResult {
  ok: boolean
  output?: string
  error?: string
}

function clipOutput(raw: string): string {
  const text = raw.length > MAX_OUTPUT_BYTES ? `${raw.slice(0, MAX_OUTPUT_BYTES)}…` : raw
  return text.trim()
}

export async function runScriptCommand(id: string): Promise<ScriptRunResult> {
  const file = resolveScriptPath(id)
  if (!file) return { ok: false, error: '脚本不存在或路径非法' }
  try {
    if (process.platform === 'win32') {
      const { stdout, stderr } = await execFileAsync(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
        { timeout: SCRIPT_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES * 4 }
      )
      return { ok: true, output: clipOutput(String(stdout ?? '') + String(stderr ?? '')) }
    }
    const executable = (statSync(file).mode & 0o111) !== 0
    try {
      const { stdout, stderr } = await execFileAsync(
        executable ? file : 'sh',
        executable ? [] : [file],
        { timeout: SCRIPT_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES * 4 }
      )
      return { ok: true, output: clipOutput(String(stdout ?? '') + String(stderr ?? '')) }
    } catch (directError) {
      const de = directError as { code?: string }
      if (!executable || de.code !== 'ENOEXEC') throw directError
      const { stdout, stderr } = await execFileAsync('sh', [file], {
        timeout: SCRIPT_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES * 4
      })
      return { ok: true, output: clipOutput(String(stdout ?? '') + String(stderr ?? '')) }
    }
  } catch (error) {
    const e = error as { message?: string; killed?: boolean; stdout?: string; stderr?: string }
    const partial = clipOutput(String(e.stdout ?? '') + (e.stderr ? `\n${e.stderr}` : ''))
    if (e.killed) {
      return {
        ok: false,
        ...(partial ? { output: partial } : {}),
        error: `执行超过 ${SCRIPT_TIMEOUT_MS / 1000}s 已终止`
      }
    }
    return { ok: false, ...(partial ? { output: partial } : {}), error: e.message ?? '执行失败' }
  }
}

export async function openScriptsDir(): Promise<{ ok: boolean; error?: string }> {
  const { dir } = ensureScriptsDir()
  try {
    await shell.openPath(dir)
    return { ok: true }
  } catch (e) {
    log.warn('script-commands', `打开脚本目录失败: ${(e as Error).message}`)
    return { ok: false, error: (e as Error).message }
  }
}
