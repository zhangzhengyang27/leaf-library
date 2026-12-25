import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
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

const DEMO_MANIFEST = {
  id: 'com.frond.demo',
  name: 'Demo',
  version: '1.0.0',
  main: 'index.html',
  commands: [
    { code: 'run', title: 'Run' },
    { code: 'sync', title: 'Sync', mode: 'action', arguments: [{ name: 'q', type: 'text' }] }
  ],
  permissions: ['clipboard.read', 'ai.run'],
  preferences: [
    { name: 'indent', label: '缩进', type: 'select', default: '2', options: ['2', '4'] }
  ],
  searchable: true,
  contextActions: [{ id: 'sum', title: '总结', contexts: ['text'], prompt: '总结 {{selection}}' }]
}

function writeDemo(dir: string, manifest: Record<string, unknown> = DEMO_MANIFEST): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), '<html></html>')
  writeFileSync(join(dir, 'plugin.json'), JSON.stringify(manifest))
}

describe('PluginRegistryService', () => {
  it('校验清单：拒绝目录名不一致与非法 main，清洗权限/参数/偏好/搜索标记', () => {
    expect(validateManifest({ id: 'a.b', name: 'x', main: 'index.html' }, 'c.d')).toBeTypeOf(
      'string'
    )
    expect(
      validateManifest({ id: 'com.frond.x', name: 'x', main: '../evil.html' }, 'com.frond.x')
    ).toBeTypeOf('string')
    expect(
      validateManifest(
        { id: 'com.frond.x', name: 'x', main: 'index.html', devServer: 'https://evil.example' },
        'com.frond.x'
      )
    ).toBeTypeOf('string')
    const ok = validateManifest(
      {
        id: 'com.frond.x',
        name: 'X',
        main: 'index.html',
        commands: [{ code: 'run', title: 'Run' }],
        permissions: ['clipboard.read', 'shell.exec'],
        preferences: [
          { name: 'indent', label: '缩进', type: 'select', default: '2', options: ['2', '4'] },
          { name: 'bad', label: '', type: 'text' }
        ],
        api: 'react',
        searchable: true,
        devServer: 'http://127.0.0.1:5173/'
      },
      'com.frond.x'
    )
    expect(typeof ok).toBe('object')
    if (typeof ok === 'object') {
      expect(ok.permissions).toEqual(['clipboard.read'])
      expect(ok.commands[0]).toMatchObject({ code: 'run', mode: 'view' })
      expect(ok.preferences).toEqual([
        { name: 'indent', label: '缩进', type: 'select', default: '2', options: ['2', '4'] }
      ])
      expect(ok.api).toBe('react')
      expect(ok.searchable).toBe(true)
      expect(ok.devServer).toBe('http://127.0.0.1:5173')
    }
  })

  it('扫描内置插件、启停、KV 与偏好声明校验、越界路径拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'leaf-plugins-'))
    try {
      writeDemo(join(root, 'com.frond.demo'))
      const bad = join(root, 'com.frond.bad')
      mkdirSync(bad, { recursive: true })
      writeFileSync(join(bad, 'plugin.json'), '{bad json')

      const svc = new PluginRegistryService(root, memoryPrefs())
      const list = svc.list()
      expect(list.plugins).toHaveLength(1)
      expect(list.plugins[0]).toMatchObject({
        id: 'com.frond.demo',
        enabled: true,
        searchable: true
      })
      expect(list.plugins[0]!.contextActions).toHaveLength(1)
      expect(list.invalid).toHaveLength(1)
      // resolveAsset 返回 realpathSync 结果（防符号链接逃逸）；macOS /var → /private/var
      expect(svc.resolveAsset('com.frond.demo', 'index.html')).toBe(
        realpathSync(join(root, 'com.frond.demo', 'index.html'))
      )
      expect(svc.resolveAsset('com.frond.demo', '../secret.txt')).toBeNull()
      expect(svc.resolveAsset('com.frond.unknown', 'index.html')).toBeNull()

      expect(svc.setEnabled('com.frond.demo', false)).toBe(true)
      expect(svc.get('com.frond.demo')?.enabled).toBe(false)
      expect(svc.setEnabled('com.frond.demo', true)).toBe(true)

      expect(svc.getPreferences('com.frond.demo').indent).toBe('2')
      expect(svc.setPreference('com.frond.demo', 'indent', '4')).toEqual({ ok: true })
      expect(svc.getPreferences('com.frond.demo').indent).toBe('4')
      expect(svc.setPreference('com.frond.demo', 'indent', '9').ok).toBe(false)
      expect(svc.setPreference('com.frond.demo', 'unknown', 'x').ok).toBe(false)
      expect(svc.getPreference('com.frond.demo', 'indent')).toEqual({ ok: true, value: '4' })

      expect(
        svc.setSearchItems('com.frond.demo', [
          { title: '汇率', action: { label: '复制', type: 'copy', payload: '1' } }
        ])
      ).toBe(true)
      expect(svc.listSearchItems()).toMatchObject([{ pluginId: 'com.frond.demo', title: '汇率' }])
      expect(svc.listContextActions()).toMatchObject([
        { pluginId: 'com.frond.demo', id: 'sum', output: 'preview' }
      ])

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

  it('导入目录（源目录名与 id 不同也可）、更新与卸载', () => {
    const root = mkdtempSync(join(tmpdir(), 'leaf-plugins-root-'))
    const srcParent = mkdtempSync(join(tmpdir(), 'leaf-plugins-src-'))
    try {
      const src = join(srcParent, 'some-download-name')
      writeDemo(src)
      const svc = new PluginRegistryService(root, memoryPrefs())
      const imp = svc.importFromDir(src, 'local')
      expect(imp.ok).toBe(true)
      expect(imp.plugin).toMatchObject({ id: 'com.frond.demo', enabled: true })
      expect(imp.plugin?.installMeta?.origin).toBe('local')
      expect(svc.get('com.frond.demo')?.name).toBe('Demo')

      writeDemo(src, { ...DEMO_MANIFEST, name: 'Demo v2', version: '2.0.0' })
      const upd = svc.importFromDir(src, 'market')
      expect(upd.ok).toBe(true)
      expect(svc.get('com.frond.demo')?.version).toBe('2.0.0')
      expect(svc.get('com.frond.demo')?.name).toBe('Demo v2')
      expect(svc.get('com.frond.demo')?.installMeta?.origin).toBe('market')

      expect(svc.removePlugin('com.frond.demo')).toEqual({ ok: true })
      expect(svc.get('com.frond.demo')).toBeNull()
      expect(svc.removePlugin('com.frond.demo').ok).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(srcParent, { recursive: true, force: true })
    }
  })

  it('开发插件登记、原地扫描与卸载', () => {
    const root = mkdtempSync(join(tmpdir(), 'leaf-plugins-root-'))
    const devDir = mkdtempSync(join(tmpdir(), 'leaf-plugins-dev-'))
    try {
      writeDemo(devDir)
      const svc = new PluginRegistryService(root, memoryPrefs())
      const reg = svc.registerDevPlugin(devDir)
      expect(reg).toEqual({ ok: true, pluginId: 'com.frond.demo' })
      const plugin = svc.get('com.frond.demo')
      expect(plugin?.installMeta?.origin).toBe('dev')
      expect(plugin?.rootDir).toBe(devDir)
      expect(svc.unregisterDevPlugin('com.frond.demo')).toEqual({ ok: true })
      expect(svc.get('com.frond.demo')).toBeNull()
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(devDir, { recursive: true, force: true })
    }
  })

  it('仓库内置插件目录包含 22 个合法清单', () => {
    const svc = new PluginRegistryService(
      join(process.cwd(), 'resources', 'frond-plugins'),
      memoryPrefs()
    )
    const list = svc.list()
    expect(list.plugins).toHaveLength(22)
    expect(list.invalid).toEqual([])
  })
})
