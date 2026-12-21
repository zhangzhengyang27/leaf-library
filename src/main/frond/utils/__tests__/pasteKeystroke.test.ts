import { describe, expect, it } from 'vitest'
import { buildPastePlan } from '../pasteKeystroke'

describe('buildPastePlan', () => {
  it('Windows 走 PowerShell SendKeys ^v', () => {
    const plan = buildPastePlan('win32')
    expect(plan.tool).toBe('powershell')
    if (plan.tool === 'powershell') expect(plan.script).toContain("SendWait('^v')")
  })

  it('macOS 走 osascript command+v', () => {
    const plan = buildPastePlan('darwin')
    expect(plan.tool).toBe('exec')
    if (plan.tool === 'exec') {
      expect(plan.command).toBe('osascript')
      expect(plan.args.join(' ')).toContain('command down')
    }
  })

  it('Linux 走 xdotool ctrl+v', () => {
    const plan = buildPastePlan('linux')
    expect(plan.tool).toBe('exec')
    if (plan.tool === 'exec') {
      expect(plan.command).toBe('xdotool')
      expect(plan.args).toContain('ctrl+v')
    }
  })

  it('不支持的平台抛错', () => {
    expect(() => buildPastePlan('freebsd' as NodeJS.Platform)).toThrow('不支持粘贴注入')
  })
})
