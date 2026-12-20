import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { PluginRegistryService, validateManifest } from '../PluginRegistryService'

function memoryPrefs(): {
  getJson: <T>(key: string, fallback: T) => T
  setJson: (key: string, value: unknown) => void
  getAll: () => Array<{ key: string; value: string }>
  delete: (key: string) => boolean
} {
  const map = new Map<string, string>()
  return {
    getJson: <T>(key: string, fallback: T): T => {
      const raw = map.get(key)
      if (!raw) return fallback
      try {
        return JSON.parse(raw) as T
      } catch {
        return fallback
      }
    },
    setJson: (key, value) => map.set(key, JSON.stringify(value)),
    getAll: () => Array.from(map.entries()).map(([key, value]) => ({ key, value })),
    delete: (key) => map.delete(key)
  }
}

describe('PluginRegistryService', () => {
  it('校验清单：拒绝目录名不一致与非法 main，权限按白名单过滤', () => {
    expect(validateManifest({ id: 'a.b', name: 'x', main: 'index.html' }, 'c.d')).toBeTypeOf(
      'string'
    )
    expect(
      validateManifest({ id: 'com.frond.x', name: 'x', main: '../evil.html' }, 'com.frond.x')
    ).toBeTypeOf('string')
    const ok = validateManifest(
      {
        id: 'com.frond.x',
        name: 'X',
        main: 'index.html',
        commands: [{ code: 'run', title: 'Run' }],
        permissions: ['clipboard.read', 'shell.exec']
      },
      'com.frond.x'
    )
    expect(typeof ok).toBe('object')
    if (typeof ok === 'object') {
      expect(ok.permissions).toEqual(['clipboard.read'])
      expect(ok.commands[0]).toMatchObject({ code: 'run', mode: 'view' })
    }
  })

  it('扫描 22 个内置插件、启停、KV 与偏好持久化、越界路径拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'leaf-plugins-'))
    try {
      const good = join(root, 'com.frond.demo')
      mkdirSync(good, { recursive: true })
      writeFileSync(join(good, 'index.html'), '<html></html>')
      writeFileSync(
        join(good, 'plugin.json'),
        JSON.stringify({
          id: 'com.frond.demo',
          name: 'Demo',
          version: '1.0.0',
          main: 'index.html',
          commands: [{ code: 'run', title: 'Run' }],
          preferences: [{ name: 'indent', default: '2' }]
        })
      )
      const bad = join(root, 'com.frond.bad')
      mkdirSync(bad, { recursive: true })
      writeFileSync(join(bad, 'plugin.json'), '{bad json')

      const svc = new PluginRegistryService(root, memoryPrefs())
      const list = svc.list()
      expect(list.plugins).toHaveLength(1)
      expect(list.plugins[0]).toMatchObject({ id: 'com.frond.demo', enabled: true })
      expect(list.invalid).toHaveLength(1)
      expect(svc.resolveAsset('com.frond.demo', 'index.html')).toBe(join(good, 'index.html'))
      expect(svc.resolveAsset('com.frond.demo', '../secret.txt')).toBeNull()
      expect(svc.resolveAsset('com.frond.unknown', 'index.html')).toBeNull()

      expect(svc.setEnabled('com.frond.demo', false)).toBe(true)
      expect(svc.get('com.frond.demo')?.enabled).toBe(false)
      expect(svc.setEnabled('com.frond.demo', true)).toBe(true)

      expect(svc.getPreferences('com.frond.demo').indent).toBe('2')
      expect(svc.setPreference('com.frond.demo', 'indent', '4')).toBe(true)
      expect(svc.getPreferences('com.frond.demo').indent).toBe('4')

      expect(svc.kvPut('com.frond.demo', 'history', { list: [1] })).toBe(true)
      expect(svc.kvGet('com.frond.demo', 'history')).toEqual({ list: [1] })
      expect(svc.kvList('com.frond.demo')).toEqual(['history'])
      expect(svc.kvPut('com.frond.demo', '../x', 1)).toBe(false)
      expect(svc.kvRemove('com.frond.demo', 'history')).toBe(true)
      expect(svc.kvGet('com.frond.demo', 'history')).toBeNull()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('仓库内置插件目录包含 22 个合法清单', () => {
    const svc = new PluginRegistryService(join(process.cwd(), 'resources', 'frond-plugins'), memoryPrefs())
    const list = svc.list()
    expect(list.plugins).toHaveLength(22)
    expect(list.invalid).toEqual([])
  })
})