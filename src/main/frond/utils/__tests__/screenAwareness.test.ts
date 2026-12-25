import { describe, expect, it } from 'vitest'
import {
  classifyContextError,
  parseFrontmostContext,
  readFrontmostContext
} from '../screenAwareness'

describe('frond screenAwareness', () => {
  it('parses app name and multi-line window title from stdout', () => {
    expect(parseFrontmostContext('Safari\nDocs — Leaf\nsecond line\n')).toEqual({
      appName: 'Safari',
      windowTitle: 'Docs — Leaf\nsecond line'
    })
    expect(parseFrontmostContext('Finder\r\n')).toEqual({ appName: 'Finder', windowTitle: null })
  })

  it('classifies osascript errors', () => {
    expect(classifyContextError('execution error: (-1719) not authorized')).toBe(
      'accessibility-denied'
    )
    expect(classifyContextError('assistive access not allowed (-25211)')).toBe(
      'accessibility-denied'
    )
    expect(classifyContextError("Can't get process")).toBe('no-frontmost')
    expect(classifyContextError('boom')).toBe('failed')
  })

  it('returns explicit unsupported on non-macOS platforms', async () => {
    const res = await readFrontmostContext({ platform: 'win32' })
    expect(res).toEqual({ ok: false, appName: null, windowTitle: null, error: 'unsupported' })
  })

  it('returns structured context on success and classified failure on denial', async () => {
    const ok = await readFrontmostContext({
      platform: 'darwin',
      exec: async () => ({ stdout: 'Xcode\nProject.swift\n', stderr: '' })
    })
    expect(ok).toEqual({ ok: true, appName: 'Xcode', windowTitle: 'Project.swift' })

    const denied = await readFrontmostContext({
      platform: 'darwin',
      exec: async () => {
        throw new Error('execution error: Not authorized to send Apple events (-1743)')
      }
    })
    expect(denied.ok).toBe(false)
    expect(denied.error).toBe('accessibility-denied')
    expect(denied.needsAccessibility).toBe(true)
  })
})
