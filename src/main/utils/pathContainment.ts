/**
 * 路径包含判定（审查 2026-12-17 P3）。
 *
 * 此前 7 处各写一份 `relative(...).startsWith('..')`，语义还不统一（有的含相等、
 * 有的不含），且 `..foo` 这种同级目录名会被误判成越界。统一到这里：
 *  - isInsideOrEqual(child, parent)：child 在 parent 内或就是 parent 本身
 *  - isStrictlyInside(child, parent)：child 严格在 parent 内（不含相等）
 * 跨盘符（win32 上 relative 返回绝对路径）一律判 false。
 */
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** 返回相对路径（'' 表示相等）；不在 parent 内返回 null */
function relativeInside(child: string, parent: string): string | null {
  const rel = relative(resolve(parent), resolve(child))
  if (rel === '') return ''
  if (isAbsolute(rel)) return null
  if (rel === '..' || rel.startsWith(`..${sep}`)) return null
  return rel
}

export function isInsideOrEqual(child: string, parent: string): boolean {
  return relativeInside(child, parent) !== null
}

export function isStrictlyInside(child: string, parent: string): boolean {
  const rel = relativeInside(child, parent)
  return rel !== null && rel !== ''
}
