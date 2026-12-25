/**
 * 前台窗口上下文（Screen Awareness 第一层：应用名 + 窗口标题）
 *
 * 仅 macOS 通过 System Events 读取前台应用名与窗口标题（需要辅助功能授权）；
 * 其它平台明确返回 unsupported，由界面给出解释，而不是静默假装有上下文。
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  formatFrontmostContext,
  type FrontmostContext,
  type FrontmostContextError
} from '../../../shared/frond/aiChat'

export type { FrontmostContext } from '../../../shared/frond/aiChat'
export type ContextError = FrontmostContextError
export { formatFrontmostContext }

const execFileAsync = promisify(execFile)
const SCRIPT_TIMEOUT_MS = 3000

export function frontmostContextScript(): string {
  return [
    'tell application "System Events"',
    'set p to first application process whose frontmost is true',
    'set appName to name of p',
    'set winTitle to ""',
    'try',
    'set winTitle to name of front window of p',
    'end try',
    'return appName & linefeed & winTitle',
    'end tell'
  ].join('\n')
}

export function parseFrontmostContext(stdout: string): {
  appName: string | null
  windowTitle: string | null
} {
  const raw = String(stdout ?? '').replace(/\r/g, '')
  const nl = raw.indexOf('\n')
  const appName = (nl === -1 ? raw : raw.slice(0, nl)).trim()
  const title = nl === -1 ? '' : raw.slice(nl + 1).trim()
  return { appName: appName || null, windowTitle: title || null }
}

export function classifyContextError(stderr: string): ContextError {
  const s = String(stderr ?? '').toLowerCase()
  if (
    s.includes('-1719') ||
    s.includes('not authorized to send apple events') ||
    s.includes('assistive access') ||
    s.includes('accessibility') ||
    s.includes('(-25211)') ||
    s.includes('-25211')
  ) {
    return 'accessibility-denied'
  }
  if (s.includes('no process') || s.includes('can’t get') || s.includes("can't get")) {
    return 'no-frontmost'
  }
  return 'failed'
}

type Exec = (script: string) => Promise<{ stdout: string; stderr: string }>

const defaultExec: Exec = async (script) => {
  const { stdout, stderr } = await execFileAsync('osascript', ['-e', script], {
    timeout: SCRIPT_TIMEOUT_MS
  })
  return { stdout, stderr }
}

export async function readFrontmostContext(
  opts: { exec?: Exec; platform?: NodeJS.Platform } = {}
): Promise<FrontmostContext> {
  const platform = opts.platform ?? process.platform
  if (platform !== 'darwin') {
    return { ok: false, appName: null, windowTitle: null, error: 'unsupported' }
  }
  const run = opts.exec ?? defaultExec
  try {
    const { stdout, stderr } = await run(frontmostContextScript())
    const parsed = parseFrontmostContext(stdout)
    if (!parsed.appName) {
      const err = stderr ? classifyContextError(stderr) : 'no-frontmost'
      return {
        ok: false,
        ...parsed,
        error: err,
        needsAccessibility: err === 'accessibility-denied'
      }
    }
    return { ok: true, ...parsed }
  } catch (error) {
    const err = classifyContextError((error as Error).message)
    return {
      ok: false,
      appName: null,
      windowTitle: null,
      error: err,
      needsAccessibility: err === 'accessibility-denied'
    }
  }
}
