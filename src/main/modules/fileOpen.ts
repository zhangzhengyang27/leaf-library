/**
 * K-05：文件关联 / “用 Leaf 打开”。
 *
 * 安装器只把 Leaf 注册为这些类型的「打开方式」候选，不抢系统默认；用户在
 * 资源管理器/Finder 里选「打开方式 → Leaf」或双击已被设为默认的文件时：
 * - Windows/Linux：文件路径出现在冷启动 argv 或 second-instance argv；
 * - macOS：走 app 的 `open-file` 事件（冷启动可能早于 ready，先存后发）。
 *
 * 与 deepLink 一样「先存后发」：渲染层还没 mount 时暂存，挂载后 take 一次。
 * 只接受真实存在的**文件**，目录/开关参数/应用自身路径一律忽略，避免从终端
 * `leaf .` 把整个工作目录导进库。
 */
import { app, BrowserWindow } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'

import { safeHandle } from '../ipc/utils'
let pending: string[] = []
let getWindow: (() => BrowserWindow | null) | null = null

/** 安装器注册的扩展名（与 electron-builder.yml fileAssociations 保持一致） */
const ASSOCIATED_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.psd',
  '.ai',
  '.sketch',
  '.fig',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.mp4',
  '.mov',
  '.webm',
  '.pdf',
  '.zip'
])

function isAssociatedFile(raw: string, cwd: string): boolean {
  if (!raw || raw.startsWith('-')) return false
  const p = resolve(cwd, raw)
  if (p === process.execPath) return false
  if (!ASSOCIATED_EXTS.has(extname(p).toLowerCase())) return false
  try {
    return statSync(p).isFile() && existsSync(p)
  } catch {
    return false
  }
}

export function filePathsFromArgv(argv: string[], cwd = process.cwd()): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const a of argv) {
    if (!isAssociatedFile(a, cwd)) continue
    const p = resolve(cwd, a)
    if (seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

function accept(paths: string[]): void {
  if (paths.length === 0) return
  const win = getWindow?.() ?? null
  if (!win || win.isDestroyed()) {
    pending = [...new Set([...pending, ...paths])]
    return
  }
  pending = []
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('app:openFiles', paths)
}

export function takePendingOpenFiles(): string[] {
  const p = pending
  pending = []
  return p
}

export function registerFileOpenHandlers(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  safeHandle('app:takeOpenFiles', () => takePendingOpenFiles())

  app.on('open-file', (event, path) => {
    event.preventDefault()
    accept(filePathsFromArgv([path]))
  })
  app.on('second-instance', (_e, argv) => {
    accept(filePathsFromArgv(argv))
  })
  // 冷启动：Windows/Linux 把文件路径当普通参数传进来；macOS 此时还没有 open-file
  accept(filePathsFromArgv(process.argv))
}
