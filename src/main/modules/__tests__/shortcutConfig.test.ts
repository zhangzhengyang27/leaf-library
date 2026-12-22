import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SHORTCUT_DEFS,
  eventMatchesAccelerator,
  findConflicts,
  normalizeAccelerator,
  validateShortcutMap
} from '../../../shared/shortcut'
import {
  defaultShortcutMap,
  getShortcutMap,
  initShortcutConfig,
  readShortcutConfig,
  resetShortcutMap,
  setShortcutMap,
  writeShortcutConfig
} from '../shortcutConfig'

const dirs: string[] = []
function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-shortcuts-'))
  dirs.push(dir)
  return join(dir, 'shortcuts.json')
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('G-02 快捷键定义与归一', () => {
  it('定义覆盖 131 个入口（菜单/模块/工具/导航/素材/设置/效率），默认键无冲突且 id 唯一', () => {
    expect(SHORTCUT_DEFS).toHaveLength(131)
    expect(new Set(SHORTCUT_DEFS.map((d) => d.id)).size).toBe(SHORTCUT_DEFS.length)
    expect(SHORTCUT_DEFS.filter((d) => d.id.startsWith('module-'))).toHaveLength(9)
    expect(SHORTCUT_DEFS.filter((d) => d.id.startsWith('tool-'))).toHaveLength(31)
    expect(SHORTCUT_DEFS.filter((d) => d.id.startsWith('settings-'))).toHaveLength(14)
    expect(findConflicts(defaultShortcutMap())).toEqual([])
  })

  it('键盘事件匹配 accelerator（Ctrl/Cmd、Alt、Shift、功能键与字母）', () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }
    expect(
      eventMatchesAccelerator({ ...base, key: 't', code: 'KeyT', altKey: true }, 'Alt+T', false)
    ).toBe(true)
    expect(eventMatchesAccelerator({ ...base, key: 't', code: 'KeyT' }, 'Alt+T', false)).toBe(false)
    expect(
      eventMatchesAccelerator(
        { ...base, key: '1', code: 'Digit1', ctrlKey: true, shiftKey: true },
        'CmdOrCtrl+Shift+1',
        false
      )
    ).toBe(true)
    expect(
      eventMatchesAccelerator(
        { ...base, key: '1', code: 'Digit1', metaKey: true, shiftKey: true },
        'CmdOrCtrl+Shift+1',
        true
      )
    ).toBe(true)
    expect(eventMatchesAccelerator({ ...base, key: 'F7', code: 'F7' }, 'F7', false)).toBe(true)
    expect(
      eventMatchesAccelerator({ ...base, key: 'Escape', code: 'Escape' }, 'Escape', false)
    ).toBe(true)
  })

  it('系统编辑快捷键不可被占用，新入口可自行绑定', () => {
    const map = defaultShortcutMap()
    map['go-tags'] = 'CmdOrCtrl+C'
    expect(validateShortcutMap(map).error).toContain('系统编辑快捷键')
    const okMap = defaultShortcutMap()
    okMap['go-tags'] = 'Alt+T'
    okMap['tool-ai'] = 'Alt+Shift+J'
    expect(validateShortcutMap(okMap).ok).toBe(true)
  })

  it('归一修饰键顺序与别名', () => {
    expect(normalizeAccelerator('shift+cmd+o')).toBe('CmdOrCtrl+Shift+O')
    expect(normalizeAccelerator('Ctrl+Alt+1')).toBe('CmdOrCtrl+Alt+1')
    expect(normalizeAccelerator('option+command+n')).toBe('CmdOrCtrl+Alt+N')
    expect(normalizeAccelerator('')).toBe('')
  })

  it('非法按键被拒', () => {
    expect(normalizeAccelerator('CmdOrCtrl+')).toBeNull()
    expect(normalizeAccelerator('Hyper+K')).toBeNull()
    expect(normalizeAccelerator('CmdOrCtrl+中')).toBeNull()
  })

  it('冲突检测忽略修饰键顺序', () => {
    const map = defaultShortcutMap()
    map['batch-rename'] = 'Shift+CmdOrCtrl+O'
    map['import-files'] = 'CmdOrCtrl+Shift+O'
    const conflicts = findConflicts(map)
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]!.ids.sort()).toEqual(['batch-rename', 'import-files'])
  })

  it('validateShortcutMap 拒绝冲突并给出错误项之外的完整值', () => {
    const map = defaultShortcutMap()
    map['bookmark'] = 'CmdOrCtrl+O'
    const result = validateShortcutMap(map)
    expect(result.ok).toBe(false)
    expect(result.conflicts[0]!.ids).toContain('bookmark')
  })
})

describe('G-02 快捷键配置持久化', () => {
  it('写入后可原样读回；损坏文件回退默认值', () => {
    const file = tempFile()
    const map = defaultShortcutMap()
    map['batch-rename'] = 'CmdOrCtrl+Alt+R'
    writeShortcutConfig(file, map)
    expect(readShortcutConfig(file)['batch-rename']).toBe('CmdOrCtrl+Alt+R')

    writeFileSync(file, '{ not json')
    expect(readShortcutConfig(file)).toEqual(defaultShortcutMap())
  })

  it('setShortcutMap 保存、reset 恢复默认', () => {
    const file = tempFile()
    initShortcutConfig(file)
    const map = getShortcutMap()
    map['module-1'] = 'CmdOrCtrl+Shift+1'
    expect(setShortcutMap(map).ok).toBe(true)
    expect(readShortcutConfig(file)['module-1']).toBe('CmdOrCtrl+Shift+1')
    resetShortcutMap()
    expect(readShortcutConfig(file)['module-1']).toBe('CmdOrCtrl+1')
  })

  it('带冲突的保存被拒绝且不落盘', () => {
    const file = tempFile()
    initShortcutConfig(file)
    const map = getShortcutMap()
    map['bookmark'] = map['import-folder']!
    const result = setShortcutMap(map)
    expect(result.ok).toBe(false)
    expect(readShortcutConfig(file)['bookmark']).toBe('CmdOrCtrl+L')
  })
})
