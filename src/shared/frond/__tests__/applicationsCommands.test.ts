import { describe, expect, it } from 'vitest'
import {
  appEntryKey,
  appSearchText,
  basenameOf,
  dedupeAppEntries,
  desktopEntryToApp,
  displayNameFromPath,
  isLaunchableAppPath,
  isNoiseAppName,
  parseDesktopFile,
  sanitizeAppEntries
} from '../applications'
import {
  MAC_MEDIA_KEYCODES,
  SYSTEM_COMMAND_META,
  VOLUME_PRESETS,
  getSystemCommandMeta,
  isSupportedSystemCommand,
  mediaKeyData1,
  systemCommandIdsForPlatform,
  systemCommandKey,
  systemCommandSearchText,
  volumeCommandId,
  volumePercentOf
} from '../systemCommands'

describe('applications 共享逻辑', () => {
  it('isLaunchableAppPath 仅接受应用扩展名', () => {
    expect(isLaunchableAppPath('/Applications/Safari.app')).toBe(true)
    expect(isLaunchableAppPath('C:\\Program Files\\App\\app.exe')).toBe(true)
    expect(isLaunchableAppPath('C:\\Menu\\Tool.lnk')).toBe(true)
    expect(isLaunchableAppPath('/usr/share/applications/foo.desktop')).toBe(true)
    expect(isLaunchableAppPath('/tmp/note.txt')).toBe(false)
    expect(isLaunchableAppPath('C:\\Windows\\System32\\notepad.exe.txt')).toBe(false)
    expect(isLaunchableAppPath(null)).toBe(false)
  })

  it('basenameOf / displayNameFromPath 同时兼容 Windows 与 POSIX 路径', () => {
    expect(basenameOf('C:\\Program Files\\Leaf\\leaf.exe')).toBe('leaf.exe')
    expect(basenameOf('/Applications/Notes.app')).toBe('Notes.app')
    expect(displayNameFromPath('C:\\Tools\\Notepad.exe')).toBe('Notepad')
    expect(displayNameFromPath('/usr/share/applications/firefox.desktop')).toBe('firefox')
    expect(displayNameFromPath('C:\\Tools\\archive.tar.gz')).toBe('archive.tar.gz')
  })

  it('appSearchText 合并名称/别名/文件名并去重', () => {
    const text = appSearchText({
      name: '记事本',
      path: 'C:\\Program Files\\Notepad\\Notepad.exe',
      aliases: ['记事本', 'notepad']
    })
    expect(text).toContain('记事本')
    expect(text).toContain('notepad')
    expect(text.split(' ').filter((w) => w === '记事本').length).toBe(1)
    expect(appEntryKey({ name: 'A', path: '/Applications/A.app' })).toBe('app:/Applications/A.app')
  })

  it('dedupeAppEntries 按路径大小写不敏感去重', () => {
    const out = dedupeAppEntries([
      { name: 'A', path: 'C:\\App\\A.exe' },
      { name: 'A2', path: 'c:\\app\\a.exe' },
      { name: 'B', path: 'C:\\App\\B.exe' }
    ])
    expect(out.map((e) => e.name)).toEqual(['A', 'B'])
  })

  it('isNoiseAppName 过滤卸载/帮助类快捷方式', () => {
    expect(isNoiseAppName('Uninstall Foo')).toBe(true)
    expect(isNoiseAppName('卸载 某某')).toBe(true)
    expect(isNoiseAppName('   ')).toBe(true)
    expect(isNoiseAppName('Visual Studio Code')).toBe(false)
  })

  it('parseDesktopFile 只读取 [Desktop Entry] 段并提取字段', () => {
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Firefox',
      'Name[zh_CN]=火狐',
      'Icon=/usr/share/icons/firefox.png',
      'Exec=firefox %u',
      '',
      '[Desktop Action new-window]',
      'Name=Open New Window',
      'Exec=firefox --new-window'
    ].join('\n')
    const entry = parseDesktopFile(content)
    expect(entry).toEqual({
      name: 'Firefox',
      type: 'Application',
      hidden: false,
      noDisplay: false,
      iconPath: '/usr/share/icons/firefox.png',
      exec: 'firefox %u'
    })
  })

  it('desktopEntryToApp 跳过隐藏项/非 Application 并保留别名', () => {
    expect(
      desktopEntryToApp({ hidden: true, noDisplay: false, name: 'X' }, 'x', '/a/x.desktop')
    ).toBeNull()
    expect(
      desktopEntryToApp({ hidden: false, noDisplay: true, name: 'X' }, 'x', '/a/x.desktop')
    ).toBeNull()
    expect(
      desktopEntryToApp(
        { hidden: false, noDisplay: false, name: 'Link', type: 'Link' },
        'x',
        '/a/x.desktop'
      )
    ).toBeNull()
    expect(
      desktopEntryToApp(
        { hidden: false, noDisplay: false, name: 'Firefox', type: 'Application' },
        'firefox',
        '/usr/share/applications/firefox.desktop'
      )
    ).toEqual({
      name: 'Firefox',
      path: '/usr/share/applications/firefox.desktop',
      aliases: ['firefox']
    })
  })

  it('sanitizeAppEntries 丢弃脏数据并限制上限', () => {
    expect(sanitizeAppEntries(null)).toEqual([])
    const cleaned = sanitizeAppEntries([
      { name: 'A', path: '/a/A.app', icon: 'data:image/png;base64,x', aliases: ['a', '', 3] },
      { name: '  ', path: '/b/B.app' },
      { name: 'C', path: 123 },
      'oops'
    ])
    expect(cleaned).toEqual([
      { name: 'A', path: '/a/A.app', icon: 'data:image/png;base64,x', aliases: ['a'] }
    ])
  })
})

describe('systemCommands 共享逻辑', () => {
  it('元数据覆盖全部基础/媒体/音量命令且 id 唯一', () => {
    const ids = SYSTEM_COMMAND_META.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(SYSTEM_COMMAND_META).toHaveLength(16)
    for (const pct of VOLUME_PRESETS) {
      expect(ids).toContain(volumeCommandId(pct))
      expect(getSystemCommandMeta(volumeCommandId(pct))?.title).toBe(`音量 ${pct}%`)
    }
    for (const id of [
      'system.lock',
      'system.sleep',
      'system.screensaver',
      'system.restart',
      'system.shutdown',
      'system.emptyTrash',
      'system.muteToggle',
      'system.showDesktop',
      'system.playPause',
      'system.nextTrack',
      'system.previousTrack'
    ]) {
      expect(getSystemCommandMeta(id)?.title.length).toBeGreaterThan(0)
      expect(ids).toContain(id)
    }
  })

  it('三平台均返回同一套命令，未知平台为空且拒绝执行', () => {
    const all = SYSTEM_COMMAND_META.map((m) => m.id)
    expect(systemCommandIdsForPlatform('darwin')).toEqual(all)
    expect(systemCommandIdsForPlatform('win32')).toEqual(all)
    expect(systemCommandIdsForPlatform('linux')).toEqual(all)
    expect(systemCommandIdsForPlatform('aix')).toEqual([])
    expect(isSupportedSystemCommand('system.lock', 'win32')).toBe(true)
    expect(isSupportedSystemCommand('system.lock', 'aix')).toBe(false)
    expect(isSupportedSystemCommand('system.rebootEvil', 'win32')).toBe(false)
  })

  it('volumePercentOf 仅接受预设档位并拒绝前导零/越界', () => {
    expect(volumePercentOf('system.volume0')).toBe(0)
    expect(volumePercentOf('system.volume25')).toBe(25)
    expect(volumePercentOf('system.volume100')).toBe(100)
    expect(volumePercentOf('system.volume025')).toBeNull()
    expect(volumePercentOf('system.volume30')).toBeNull()
    expect(volumePercentOf('system.volume101')).toBeNull()
    expect(volumePercentOf('system.volume-5')).toBeNull()
  })

  it('mediaKeyData1 编码与搜索文本/键名', () => {
    expect(mediaKeyData1(MAC_MEDIA_KEYCODES.playPause, true)).toBe((16 << 16) | (0xa << 8))
    expect(mediaKeyData1(MAC_MEDIA_KEYCODES.nextTrack, false)).toBe((19 << 16) | (0xb << 8))
    expect(systemCommandKey('system.lock')).toBe('syscmd:system.lock')
    const meta = getSystemCommandMeta('system.lock')!
    expect(systemCommandSearchText(meta)).toContain('锁定屏幕')
    expect(systemCommandSearchText(meta)).toContain('system.lock')
  })
})
