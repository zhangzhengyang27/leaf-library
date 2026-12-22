import { describe, it, expect } from 'vitest'
import { previewFormatExtOf } from '../assetTypes'

describe('previewFormatExtOf · 格式预览扩展名归一', () => {
  it('普通文件按点后扩展名小写返回', () => {
    expect(previewFormatExtOf('notes.md')).toBe('md')
    expect(previewFormatExtOf('DATA.CSV')).toBe('csv')
    expect(previewFormatExtOf('C:\\dir\\app.ts')).toBe('ts')
  })

  it('无点文件名按 basename 白名单匹配 Dockerfile / Containerfile / Makefile', () => {
    expect(previewFormatExtOf('Dockerfile')).toBe('dockerfile')
    expect(previewFormatExtOf('Dockerfile.dev')).toBe('dockerfile')
    expect(previewFormatExtOf('api.dockerfile')).toBe('dockerfile')
    expect(previewFormatExtOf('Containerfile')).toBe('dockerfile')
    expect(previewFormatExtOf('Makefile')).toBe('makefile')
    expect(previewFormatExtOf('/repo/justfile')).toBe('justfile')
  })

  it('.env 与 .env.* 归为 env', () => {
    expect(previewFormatExtOf('.env')).toBe('env')
    expect(previewFormatExtOf('.env.local')).toBe('env')
    expect(previewFormatExtOf('.env.production')).toBe('env')
  })

  it('未知无点文件名仍返回空串', () => {
    expect(previewFormatExtOf('LICENSE')).toBe('')
    expect(previewFormatExtOf('')).toBe('')
  })
})
