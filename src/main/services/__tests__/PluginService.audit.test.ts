/**
 * M-07：插件 host API 审计。临时 userData，不碰真实库。
 */
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { PluginService } from '../PluginService'

const prefs = { get: () => null, set: () => undefined }

describe('PluginService.audit（M-07）', () => {
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'leaf-plugin-audit-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('每次调用写一行 JSONL，包含插件/方法/放行/细节', () => {
    const svc = new PluginService(dir, prefs)
    expect(svc.audit('com.demo.inspector', 'library.tags', true)).toEqual({ ok: true })
    expect(
      svc.audit('com.demo.inspector', 'selection.addTags', false, '缺少权限：write:tags')
    ).toEqual({
      ok: true
    })
    const lines = readFileSync(join(dir, 'plugin-audit.log'), 'utf-8').trim().split('\n')
    expect(lines).toHaveLength(2)
    const first = JSON.parse(lines[0])
    expect(first.plugin).toBe('com.demo.inspector')
    expect(first.method).toBe('library.tags')
    expect(first.allowed).toBe(true)
    const second = JSON.parse(lines[1])
    expect(second.allowed).toBe(false)
    expect(second.detail).toContain('write:tags')
  })

  it('拒绝非法插件 id / 方法名，不写日志', () => {
    const svc = new PluginService(dir, prefs)
    expect(svc.audit('../../etc', 'library.tags', true).ok).toBe(false)
    expect(svc.audit('com.demo', 'bad method; rm -rf', true).ok).toBe(false)
    expect(existsSync(join(dir, 'plugin-audit.log'))).toBe(false)
  })

  it('超过 2MB 轮转为 .1，日志不会无限增长', () => {
    const svc = new PluginService(dir, prefs)
    const log = join(dir, 'plugin-audit.log')
    writeFileSync(log, 'x'.repeat(2 * 1024 * 1024 + 1))
    expect(svc.audit('com.demo', 'library.stats', true)).toEqual({ ok: true })
    expect(existsSync(`${log}.1`)).toBe(true)
    expect(statSync(log).size).toBeLessThan(1024)
  })

  it('detail 截断到 500 字，避免插件把整段文本灌进日志', () => {
    const svc = new PluginService(dir, prefs)
    svc.audit('com.demo', 'library.stats', true, 'x'.repeat(2000))
    const row = JSON.parse(readFileSync(join(dir, 'plugin-audit.log'), 'utf-8').trim())
    expect(row.detail).toHaveLength(500)
  })
})
