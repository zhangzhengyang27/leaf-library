import { describe, expect, it } from 'vitest'
import {
  isAppExcluded,
  normalizeAppName,
  parseExcludedApps,
  resetForegroundAppCache
} from '../foregroundApp'

describe('C-09 前台应用排除', () => {
  it('归一化进程名：路径、.exe、大小写', () => {
    resetForegroundAppCache()
    expect(normalizeAppName('C:\\Program Files\\KeePassXC\\KeePassXC.exe')).toBe('keepassxc')
    expect(normalizeAppName('  WeChat  ')).toBe('wechat')
    expect(normalizeAppName('')).toBe('')
  })

  it('清单支持换行/中英文逗号/分号并去重', () => {
    expect(parseExcludedApps('KeePassXC.exe\nwechat，1Password; keepassxc')).toEqual([
      'keepassxc',
      'wechat',
      '1password'
    ])
  })

  it('命中排除应用（大小写/.exe 不敏感）', () => {
    const list = parseExcludedApps('KeePassXC\nWeChat')
    expect(isAppExcluded('keepassxc.exe', list)).toBe(true)
    expect(isAppExcluded('WECHAT', list)).toBe(true)
    expect(isAppExcluded('Code', list)).toBe(false)
  })

  it('探测不到前台应用时永不误排除', () => {
    expect(isAppExcluded('', ['keepassxc'])).toBe(false)
    expect(isAppExcluded(undefined, ['keepassxc'])).toBe(false)
  })
})
