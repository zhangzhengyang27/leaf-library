import { describe, expect, it } from 'vitest'
import {
  assignUniqueWindowIds,
  browserKindFromVersion,
  buildMenuClickScript,
  buildMenuListScript,
  deriveDisplayName,
  escapeAppleScriptString,
  isProtectedProcess,
  parseAppleScriptTabs,
  parseCdpTabId,
  parseCdpTargets,
  parseMenuBarListing,
  parsePsOutput,
  parseTrashInfo,
  parseWindowsProcessJson
} from '../systemTools'

describe('assignUniqueWindowIds', () => {
  it('同 pid+标题的重复窗口生成 #2 后缀与 occurrence', () => {
    const rows = assignUniqueWindowIds([
      { appName: 'Chrome', pid: 10, title: '新标签页', handle: '0x1' },
      { appName: 'Chrome', pid: 10, title: '新标签页', handle: '0x2' },
      { appName: 'Code', pid: 20, title: 'main.ts' }
    ])
    expect(rows.map((r) => r.id)).toEqual([
      'Chrome-10-新标签页',
      'Chrome-10-新标签页#2',
      'Code-20-main.ts'
    ])
    expect(rows.map((r) => r.occurrence)).toEqual([1, 2, 1])
    expect(rows[0]?.handle).toBe('0x1')
    expect(rows[2]?.handle).toBeUndefined()
  })
})

describe('parsePsOutput / deriveDisplayName', () => {
  it('解析 ps 定宽输出并按 CPU 降序，畸形行跳过', () => {
    const out = [
      '  123  1.5  2.0 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '  456 12.0  8.5 /usr/bin/node /tmp/server.js --port 3000',
      'bad line',
      '  789  0.0  1.0 /usr/bin/foo',
      ''
    ].join('\n')
    const rows = parsePsOutput(out)
    expect(rows.map((r) => r.pid)).toEqual([456, 123, 789])
    expect(rows[0]).toMatchObject({
      cpu: 12,
      mem: 8.5,
      command: '/usr/bin/node /tmp/server.js --port 3000'
    })
    expect(rows[1]?.displayName).toBe('Google Chrome')
    expect(rows[2]?.displayName).toBe('foo')
  })

  it('deriveDisplayName 处理 .app、Windows exe 与普通路径', () => {
    expect(deriveDisplayName('/Applications/Safari.app/Contents/MacOS/Safari')).toBe('Safari')
    expect(deriveDisplayName('C:\\Program Files\\Leaf\\Leaf.exe')).toBe('Leaf')
    expect(deriveDisplayName('/usr/bin/bash')).toBe('bash')
  })
})

describe('parseWindowsProcessJson', () => {
  it('兼容单个对象与数组，归一化并按 CPU 排序、裁剪越界值', () => {
    const single = parseWindowsProcessJson(
      JSON.stringify({ pid: 100, cpu: 5.5, mem: 12.5, command: 'C:\\A\\a.exe', displayName: 'a' })
    )
    expect(single).toHaveLength(1)
    expect(single[0]).toMatchObject({ pid: 100, cpu: 5.5, mem: 12.5, displayName: 'a' })
    const rows = parseWindowsProcessJson(
      JSON.stringify([
        { pid: 1, cpu: -4, mem: 0, displayName: 'idle' },
        { pid: 2, cpu: 200, mem: 300, command: 'C:\\B\\b.exe', displayName: 'b' },
        { pid: 'x', cpu: 1, mem: 1, displayName: 'bad' }
      ])
    )
    expect(rows.map((r) => r.pid)).toEqual([2, 1])
    expect(rows[0]).toMatchObject({ cpu: 100, mem: 100, displayName: 'b' })
    expect(parseWindowsProcessJson('not json')).toEqual([])
  })
})

describe('isProtectedProcess', () => {
  const ownPid = 500
  const ownDir = 'C:\\Program Files\\Leaf'
  it('拒绝 pid<=1、自身进程、自身目录与核心系统进程', () => {
    expect(
      isProtectedProcess({ pid: 1, displayName: 'init', command: '/sbin/init' }, ownPid, ownDir)
    ).toBe(true)
    expect(
      isProtectedProcess({ pid: ownPid, displayName: 'Leaf', command: 'Leaf.exe' }, ownPid, ownDir)
    ).toBe(true)
    expect(
      isProtectedProcess(
        {
          pid: 600,
          displayName: 'Leaf',
          command: 'C:\\Program Files\\Leaf\\Leaf.exe --type=renderer'
        },
        ownPid,
        ownDir
      )
    ).toBe(true)
    expect(
      isProtectedProcess(
        { pid: 601, displayName: 'lsass', command: 'C:\\Windows\\lsass.exe' },
        ownPid,
        ownDir
      )
    ).toBe(true)
    expect(
      isProtectedProcess({ pid: 602, displayName: 'Dock', command: '/System/Dock' }, ownPid, ownDir)
    ).toBe(true)
    expect(
      isProtectedProcess(
        { pid: 700, displayName: 'chrome', command: 'C:\\Chrome\\chrome.exe' },
        ownPid,
        ownDir
      )
    ).toBe(false)
  })
})

describe('菜单栏纯逻辑', () => {
  it('解析列表输出并生成 pathLabel，缺列行丢弃', () => {
    const out = ['Safari\t文件\t新建标签页\tshift\t', 'Safari\t文件\t导出', 'bad', ''].join('\n')
    const items = parseMenuBarListing(out)
    expect(items).toEqual([{ segments: ['文件'], title: '导出', pathLabel: '文件' }])
    const ok = parseMenuBarListing('App\t文件\t导出为\tPDF')
    expect(ok).toEqual([{ segments: ['文件', '导出为'], title: 'PDF', pathLabel: '文件 › 导出为' }])
  })

  it('AppleScript 字符串转义与点击脚本按 pid 寻址', () => {
    expect(escapeAppleScriptString('a"b\\c')).toBe('a\\"b\\\\c')
    const script = buildMenuClickScript(['文件', '导出'], 'PDF', 123)
    expect(script).toContain('first application process whose unix id is 123')
    expect(script).toContain(
      'menu item "PDF" of menu 1 of menu item "导出" of menu 1 of menu bar item "文件"'
    )
    expect(buildMenuListScript(3, 456)).toContain(
      'set fps to first application process whose unix id is 456'
    )
    expect(buildMenuListScript(2)).toContain('first application process whose frontmost is true')
  })
})

describe('浏览器标签清理逻辑', () => {
  it('parseCdpTargets 仅保留 page 目标并编码端口', () => {
    const tabs = parseCdpTargets(
      [
        { id: 'AAA', type: 'page', title: 'Example', url: 'https://example.com' },
        { id: 'BBB', type: 'background_page', title: 'svc', url: '' },
        { id: '', type: 'page', title: 'bad', url: '' }
      ],
      9222,
      'chrome'
    )
    expect(tabs).toEqual([
      {
        id: 'cdp:9222:AAA',
        browser: 'chrome',
        title: 'Example',
        url: 'https://example.com',
        windowId: 0,
        tabIndex: 1,
        debugPort: 9222,
        targetId: 'AAA'
      }
    ])
    expect(browserKindFromVersion({ Browser: 'Edg/142.0' })).toBe('edge')
    expect(browserKindFromVersion({ Browser: 'Brave/1.0' })).toBe('brave')
    expect(browserKindFromVersion({})).toBe('chrome')
  })

  it('parseCdpTabId 校验端口与 targetId 白名单', () => {
    expect(parseCdpTabId({ id: 'cdp:9222:AAA_1-z' })).toEqual({ port: 9222, targetId: 'AAA_1-z' })
    expect(parseCdpTabId({ id: 'cdp:99999:AAA' })).toBeNull()
    expect(parseCdpTabId({ id: 'cdp:9222:../bad' })).toBeNull()
    expect(parseCdpTabId({ id: 'chrome:1:2', debugPort: 0 })).toBeNull()
  })

  it('parseAppleScriptTabs 解析 macOS 输出', () => {
    expect(parseAppleScriptTabs('1||2||标题||https://a.com\n', 'chrome')).toEqual([
      {
        id: 'chrome:1:2',
        browser: 'chrome',
        title: '标题',
        url: 'https://a.com',
        windowId: 1,
        tabIndex: 2
      }
    ])
  })
})

describe('parseTrashInfo', () => {
  it('解析 freedesktop trashinfo 的 URL 编码路径与删除时间', () => {
    const rec = parseTrashInfo(
      '[Trash Info]\nPath=/home/me/%E6%96%87%E6%A1%A3/a.txt\nDeletionDate=2026-12-20T10:30:00\n'
    )
    expect(rec?.originalPath).toBe('/home/me/文档/a.txt')
    expect(rec?.deletedAt).toBeTypeOf('number')
    expect(parseTrashInfo('Path=relative\n')).toBeNull()
    expect(parseTrashInfo('[Trash Info]\n')).toBeNull()
  })
})
