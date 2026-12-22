import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  getDisplayColorProfile,
  getDisplayColorProfileState,
  initDisplayConfig,
  readDisplayConfig,
  setDisplayColorProfile,
  writeDisplayConfig
} from '../displayConfig'

const tempDirs: string[] = []
function tempFile(name = 'display.json'): string {
  const dir = mkdtempSync(join(tmpdir(), 'leaf-display-'))
  tempDirs.push(dir)
  return join(dir, name)
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('色彩管理配置持久化', () => {
  it('缺文件/坏文件回退未管理', () => {
    const file = tempFile()
    expect(readDisplayConfig(file)).toEqual({ colorProfile: 'unmanaged' })
    writeFileSyncRaw(file, '{bad json')
    expect(readDisplayConfig(file)).toEqual({ colorProfile: 'unmanaged' })
    writeFileSyncRaw(file, JSON.stringify({ colorProfile: 'nonsense' }))
    expect(readDisplayConfig(file)).toEqual({ colorProfile: 'unmanaged' })
  })

  it('写入后可读回并原子落盘', () => {
    const file = tempFile()
    writeDisplayConfig(file, { colorProfile: 'display-p3' })
    expect(readDisplayConfig(file)).toEqual({ colorProfile: 'display-p3' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ colorProfile: 'display-p3' })
  })

  it('srgb / display-p3 启动时注入命令行开关，unmanaged 不注入', () => {
    const file = tempFile()
    writeDisplayConfig(file, { colorProfile: 'srgb' })
    const calls: Array<[string, string]> = []
    expect(initDisplayConfig(file, (k, v) => calls.push([k, v]))).toBe('srgb')
    expect(calls).toEqual([['force-color-profile', 'srgb']])
    expect(getDisplayColorProfile()).toBe('srgb')

    writeDisplayConfig(file, { colorProfile: 'display-p3' })
    const p3Calls: Array<[string, string]> = []
    expect(initDisplayConfig(file, (k, v) => p3Calls.push([k, v]))).toBe('display-p3')
    expect(p3Calls).toEqual([['force-color-profile', 'display-p3']])

    writeDisplayConfig(file, { colorProfile: 'unmanaged' })
    const noneCalls: Array<[string, string]> = []
    expect(initDisplayConfig(file, (k, v) => noneCalls.push([k, v]))).toBe('unmanaged')
    expect(noneCalls).toEqual([])
  })

  it('切换后返回 restartRequired，回到已生效配置则无需重启', () => {
    const file = tempFile()
    initDisplayConfig(file, () => {})
    const changed = setDisplayColorProfile('srgb')
    expect(changed).toMatchObject({
      ok: true,
      profile: 'srgb',
      appliedProfile: 'unmanaged',
      restartRequired: true
    })
    expect(readDisplayConfig(file)).toEqual({ colorProfile: 'srgb' })
    expect(existsSync(`${file}.tmp`)).toBe(false)

    const back = setDisplayColorProfile('unmanaged')
    expect(back).toMatchObject({
      ok: true,
      profile: 'unmanaged',
      appliedProfile: 'unmanaged',
      restartRequired: false
    })
    expect(getDisplayColorProfileState().restartRequired).toBe(false)

    const invalid = setDisplayColorProfile('rec2020')
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toBeTruthy()
    expect(getDisplayColorProfile()).toBe('unmanaged')
  })
})

function writeFileSyncRaw(file: string, content: string): void {
  writeFileSync(file, content, 'utf8')
}
