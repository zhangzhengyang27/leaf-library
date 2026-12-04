/**
 * 探测当前进程能否创建符号链接。
 *
 * Windows 非管理员且未开「开发者模式」时 symlinkSync 抛 EPERM；用 skipIf 让
 * 依赖软链的用例在那种环境里跳过，而不是把平台限制误报成产品缺陷。
 */
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function canSymlink(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-symlink-probe-'))
  try {
    const target = join(dir, 'target.txt')
    writeFileSync(target, 'x')
    symlinkSync(target, join(dir, 'link.txt'))
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
