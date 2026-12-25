// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ensureFontInstalledStatuses,
  getFontInstallRecord,
  getFontInstallState,
  resetFontInstallStatusCache
} from '../fontInstallStatus'
import { resetInstalledFontFamiliesCache } from '@renderer/utils/installedFonts'

const fontInfo = vi.fn<
  [string],
  Promise<{
    familyName: string
    subfamilyName: string
    fullName: string
    variationAxes: []
  } | null>
>()
const installedFontFamilies = vi.fn<[], Promise<string[]>>()

beforeEach(() => {
  resetFontInstallStatusCache()
  resetInstalledFontFamiliesCache()
  fontInfo.mockReset()
  installedFontFamilies.mockReset()
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      ...(window.api as unknown as Record<string, unknown> | undefined),
      photos: {
        ...((window.api as unknown as { photos?: Record<string, unknown> } | undefined)?.photos ??
          {}),
        fontInfo,
        installedFontFamilies
      }
    }
  })
})

afterEach(() => {
  resetFontInstallStatusCache()
  resetInstalledFontFamiliesCache()
})

describe('fontInstallStatus · 字体安装态共享缓存', () => {
  it('区分已安装/未安装，并缓存展示名与结果', async () => {
    installedFontFamilies.mockResolvedValue(['Source Han Sans SC'])
    fontInfo.mockImplementation(async (filePath) =>
      filePath.endsWith('installed.ttf')
        ? {
            familyName: 'Source Han Sans SC',
            subfamilyName: 'Bold',
            fullName: 'Source Han Sans SC Bold',
            variationAxes: []
          }
        : {
            familyName: 'Missing Font',
            subfamilyName: 'Regular',
            fullName: 'Missing Font',
            variationAxes: []
          }
    )
    ensureFontInstalledStatuses([
      { id: 'a', filePath: '/fonts/installed.ttf', fileName: 'installed.ttf' },
      { id: 'b', filePath: '/fonts/missing.ttf', fileName: 'missing.ttf' },
      { id: 'img', filePath: '/img/a.png', fileName: 'a.png' }
    ])
    await vi.waitFor(() => {
      expect(getFontInstallState('a')).toBe('installed')
      expect(getFontInstallState('b')).toBe('not-installed')
    })
    expect(getFontInstallRecord('a')?.label).toBe('Source Han Sans SC Bold')
    expect(getFontInstallRecord('b')?.label).toBe('Missing Font')
    expect(fontInfo).toHaveBeenCalledTimes(2)
    expect(fontInfo).not.toHaveBeenCalledWith('/img/a.png')
  })

  it('同一 photo.id 去重：重复 ensure 不重复发 IPC', async () => {
    installedFontFamilies.mockResolvedValue([])
    fontInfo.mockResolvedValue({
      familyName: 'X',
      subfamilyName: 'Regular',
      fullName: 'X',
      variationAxes: []
    })
    const photo = { id: 'x', filePath: '/fonts/x.ttf', fileName: 'x.ttf' }
    ensureFontInstalledStatuses([photo])
    ensureFontInstalledStatuses([photo])
    await vi.waitFor(() => expect(getFontInstallState('x')).toBe('not-installed'))
    ensureFontInstalledStatuses([photo])
    expect(fontInfo).toHaveBeenCalledTimes(1)
  })

  it('字体元数据解析失败或 IPC 抛错 → unknown（不误归入已安装/未安装）', async () => {
    installedFontFamilies.mockResolvedValue(['Arial'])
    fontInfo.mockImplementation(async (filePath) => {
      if (filePath.endsWith('null.ttf')) return null
      throw new Error('boom')
    })
    ensureFontInstalledStatuses([
      { id: 'n', filePath: '/fonts/null.ttf', fileName: 'null.ttf' },
      { id: 'e', filePath: '/fonts/err.ttf', fileName: 'err.ttf' }
    ])
    await vi.waitFor(() => {
      expect(getFontInstallState('n')).toBe('unknown')
      expect(getFontInstallState('e')).toBe('unknown')
    })
  })
})
