#!/usr/bin/env node
/**
 * J-07：preload 契约校验。
 *
 * 只做静态扫描，不启动 Electron：
 * - 主进程侧：ipcMain.handle/on、safeHandle(channel, handler)、registerHandlers({...})、
 *   registerPhotoHandlers({...})、registerPrefixedHandlers(prefix, {...}) 注册的通道；
 * - preload 侧：ipcRenderer.invoke/send 调用的通道。
 * 任何 invoke/send 目标没有对应主进程处理器即失败，避免“类型里有、运行时没有”的残留。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const MAIN_DIR = join(ROOT, 'src/main')
const PRELOAD_DIR = join(ROOT, 'src/preload')

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      // 只扫生产代码：测试里也会注册用于验证的假通道
      if (name === '__tests__') continue
      walk(full, out)
    } else if (full.endsWith('.ts') && !full.endsWith('.test.ts')) out.push(full)
  }
  return out
}

function propName(node) {
  if (!node) return null
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) {
    return node.text
  }
  return null
}

const fnReturnKeys = new Map()

function objectKeys(node, seen = new Set()) {
  if (!node || !ts.isObjectLiteralExpression(node)) return []
  const keys = []
  for (const p of node.properties) {
    if (ts.isSpreadAssignment(p) && ts.isCallExpression(p.expression)) {
      const name = calleeText(p.expression.expression)
      if (fnReturnKeys.has(name) && !seen.has(name)) {
        seen.add(name)
        keys.push(...fnReturnKeys.get(name))
      }
      continue
    }
    const n = propName(p.name)
    if (n) keys.push(n)
  }
  return keys
}

function collectFnReturns(sf) {
  for (const stmt of sf.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.body || !stmt.name) continue
    const keys = []
    for (const st of stmt.body.statements) {
      if (!ts.isReturnStatement(st) || !st.expression || !ts.isObjectLiteralExpression(st.expression)) continue
      for (const p of st.expression.properties) {
        if (ts.isSpreadAssignment(p) && ts.isCallExpression(p.expression)) continue
        const k = propName(p.name)
        if (k) keys.push(k)
      }
    }
    if (keys.length) fnReturnKeys.set(stmt.name.text, keys)
  }
}

function calleeText(expr) {
  if (ts.isIdentifier(expr)) return expr.text
  if (ts.isPropertyAccessExpression(expr)) return `${calleeText(expr.expression)}.${expr.name.text}`
  return ''
}

function firstStringArg(call) {
  const a = call.arguments[0]
  return a && ts.isStringLiteralLike(a) ? a.text : null
}

const mainChannels = new Set()
const registeredAt = new Map()
const duplicates = []

function addMain(channel, file) {
  if (!channel) return
  if (mainChannels.has(channel)) duplicates.push(`${channel}（${registeredAt.get(channel)} / ${file}）`)
  else {
    mainChannels.add(channel)
    registeredAt.set(channel, file)
  }
}

for (const file of walk(MAIN_DIR)) {
  const text = readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  collectFnReturns(sf)
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const name = calleeText(node.expression)
      if (name === 'ipcMain.handle' || name === 'ipcMain.on' || name === 'safeHandle') {
        const ch = firstStringArg(node)
        if (ch) addMain(ch, file)
      } else if (name === 'registerHandlers' && node.arguments[0]) {
        for (const key of objectKeys(node.arguments[0])) addMain(key, file)
      } else if (name === 'registerPhotoHandlers' && node.arguments[0]) {
        for (const key of objectKeys(node.arguments[0])) addMain(`photos:${key}`, file)
      } else if (name === 'registerPrefixedHandlers') {
        const prefix = firstStringArg(node)
        const methods = node.arguments[1]
        if (prefix && methods) {
          for (const key of objectKeys(methods)) addMain(`${prefix}:${key}`, file)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
}

const preloadCalls = new Map()
for (const file of walk(PRELOAD_DIR)) {
  const text = readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const name = calleeText(node.expression)
      if (name.endsWith('ipcRenderer.invoke') || name.endsWith('ipcRenderer.send')) {
        const ch = firstStringArg(node)
        if (ch) preloadCalls.set(ch, file)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
}

const missing = [...preloadCalls.keys()].filter((ch) => !mainChannels.has(ch)).sort()
const unused = [...mainChannels.keys()].filter((ch) => !preloadCalls.has(ch)).sort()

console.log(
  `[ipc-contract] main=${mainChannels.size} preload=${preloadCalls.size} missing=${missing.length} unused=${unused.length}`
)
if (duplicates.length) {
  console.error('[ipc-contract] 重复注册（后注册会覆盖前者）：')
  for (const d of duplicates) console.error(`  - ${d}`)
}
if (missing.length) {
  console.error('[ipc-contract] preload 调用了未注册通道：')
  for (const ch of missing) console.error(`  - ${ch}  (${preloadCalls.get(ch)})`)
  process.exitCode = 1
}
if (duplicates.length) process.exitCode = 1

// unused 只提示不失败：主进程可能有内部/事件型通道，或渲染层按条件延迟调用
if (unused.length && process.env.IPC_CONTRACT_VERBOSE === '1') {
  console.log('[ipc-contract] 未被 preload 引用的主进程通道：')
  for (const ch of unused) console.log(`  - ${ch}`)
}
