#!/usr/bin/env node
/**
 * preload 参数转发校验。
 *
 * src/preload/index.ts 的 `const api: API = {...}` 里，实现函数参数少于
 * index.d.ts 的声明时 TypeScript 不会报错（函数参数可忽略多余实参），
 * 曾导致 photos.addMultiple / importPaths / importFolderTree 漏传 duplicatePolicy。
 * 这里用 TS AST 比对两层的方法参数个数，少传即失败。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const DTS = join(ROOT, 'src/preload/index.d.ts')
const IMPL = join(ROOT, 'src/preload/index.ts')

function parse(file) {
  const text = readFileSync(file, 'utf8')
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
}

function declaredArity(params) {
  const rest = params.some((p) => !!p.dotDotDotToken)
  const min = params.filter((p) => !p.questionToken && !p.initializer && !p.dotDotDotToken).length
  const max = rest ? Infinity : params.length
  return { min, max }
}

/** 递归收集 interface API 的嵌套方法签名：`photos.importPaths` */
const declared = new Map()

function collectTypeMembers(prefix, name, typeNode) {
  const full = prefix ? `${prefix}.${name}` : name
  if (ts.isFunctionTypeNode(typeNode)) {
    declared.set(full, declaredArity(typeNode.parameters))
    return
  }
  if (ts.isTypeLiteralNode(typeNode)) {
    for (const m of typeNode.members) {
      if (ts.isPropertySignature(m) && m.type && m.name) {
        const key = m.name.getText()
        collectTypeMembers(full, key.replace(/^['"]|['"]$/g, ''), m.type)
      } else if (ts.isMethodSignature(m)) {
        declared.set(`${full}.${m.name.getText()}`, declaredArity(m.parameters))
      }
    }
  }
}

function visitDts(node) {
  if (
    ts.isInterfaceDeclaration(node) &&
    (node.name.text === 'API' || node.name.text.endsWith('API'))
  ) {
    for (const m of node.members) {
      if (ts.isPropertySignature(m) && m.type && m.name) {
        const key = m.name.getText().replace(/^['"]|['"]$/g, '')
        collectTypeMembers('', key, m.type)
      } else if (ts.isMethodSignature(m)) {
        declared.set(m.name.getText(), declaredArity(m.parameters))
      }
    }
  }
  ts.forEachChild(node, visitDts)
}
visitDts(parse(DTS))
const API_DIR = join(ROOT, 'src/preload/api')
for (const name of readdirSync(API_DIR)) {
  if (name.endsWith('.d.ts')) visitDts(parse(join(API_DIR, name)))
}

/** 收集实现对象里的函数属性：{ photos: { importPaths: (a, b) => ... } } */
const impl = new Map()

function visitImpl(node, prefix) {
  if (!ts.isObjectLiteralExpression(node)) return
  for (const p of node.properties) {
    if (!ts.isPropertyAssignment(p)) continue
    const name = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null
    if (!name) continue
    const full = prefix ? `${prefix}.${name}` : name
    const init = p.initializer
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
      const params = init.parameters
      const rest = params.some((x) => !!x.dotDotDotToken)
      impl.set(full, { count: params.length, rest })
    } else if (ts.isObjectLiteralExpression(init)) {
      visitImpl(init, full)
    }
  }
}

function visitImplRoot(node) {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.name.text === 'api' &&
    node.initializer
  ) {
    visitImpl(node.initializer, '')
  }
  ts.forEachChild(node, visitImplRoot)
}
visitImplRoot(parse(IMPL))

const issues = []
for (const [path, dec] of declared) {
  const im = impl.get(path)
  if (!im) {
    issues.push(`缺少实现：${path}`)
    continue
  }
  if (im.rest || dec.max === Infinity) continue
  if (im.count < dec.max) {
    issues.push(`少传参数：${path} 声明最多 ${dec.max} 个，实现只接收 ${im.count} 个`)
  }
}
for (const path of impl.keys()) {
  if (!declared.has(path)) issues.push(`实现多出未声明方法：${path}`)
}

if (issues.length > 0) {
  console.error('[preload-arity] 发现 preload 参数/方法不一致：')
  for (const i of issues) console.error(`  - ${i}`)
  process.exit(1)
}
console.log(`[preload-arity] OK（比对 ${declared.size} 个 API 方法）`)