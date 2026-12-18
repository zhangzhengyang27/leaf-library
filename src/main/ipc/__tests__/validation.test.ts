// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { randomUUID } from 'crypto'
import { PHOTO_IPC_SCHEMAS } from '../photosSchemas'
import {
  IpcValidationError,
  declaredMaxArgs,
  validateIpcArgs,
  validateIpcArity
} from '../validation'

describe('I-07 · IPC schema 校验', () => {
  const id = randomUUID()

  it('删除文件夹：uuid + 可选 boolean；缺参/坏 id 拒绝', () => {
    expect(
      validateIpcArgs('photos:deletePhotoFolder', PHOTO_IPC_SCHEMAS.deletePhotoFolder, [id, true])
    ).toEqual([id, true])
    expect(() =>
      validateIpcArgs('photos:deletePhotoFolder', PHOTO_IPC_SCHEMAS.deletePhotoFolder, ['../../x'])
    ).toThrow(IpcValidationError)
  })

  it('批量删除：uuid 数组；非数组/非 uuid 项拒绝', () => {
    expect(
      validateIpcArgs('photos:deleteMultiple', PHOTO_IPC_SCHEMAS.deleteMultiple, [
        [id, randomUUID()]
      ])
    ).toHaveLength(1)
    expect(() =>
      validateIpcArgs('photos:deleteMultiple', PHOTO_IPC_SCHEMAS.deleteMultiple, [id])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:deleteMultiple', PHOTO_IPC_SCHEMAS.deleteMultiple, [['not-uuid']])
    ).toThrow(IpcValidationError)
  })

  it('导入路径：只校验形状；空数组/超长路径拒绝', () => {
    expect(
      validateIpcArgs('photos:importPaths', PHOTO_IPC_SCHEMAS.importPaths, [['/tmp/a.png'], null])
    ).toEqual([['/tmp/a.png'], null])
    expect(() =>
      validateIpcArgs('photos:importPaths', PHOTO_IPC_SCHEMAS.importPaths, [[], null])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:importPaths', PHOTO_IPC_SCHEMAS.importPaths, [['x'.repeat(4097)]])
    ).toThrow(IpcValidationError)
  })

  it('裁切封面：uuid + 0–1 归一化框；路径/坏 id/越界框拒绝', () => {
    const rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }
    expect(
      validateIpcArgs('photos:setCropThumbnail', PHOTO_IPC_SCHEMAS.setCropThumbnail, [id, rect])
    ).toEqual([id, rect])
    expect(
      validateIpcArgs('photos:getCropThumbnail', PHOTO_IPC_SCHEMAS.getCropThumbnail, [id])
    ).toEqual([id])
    expect(() =>
      validateIpcArgs('photos:getCropThumbnail', PHOTO_IPC_SCHEMAS.getCropThumbnail, ['../../x'])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:clearCropThumbnail', PHOTO_IPC_SCHEMAS.clearCropThumbnail, [
        'not-uuid'
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:setCropThumbnail', PHOTO_IPC_SCHEMAS.setCropThumbnail, [
        id,
        { ...rect, w: 2 }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:setCropThumbnail', PHOTO_IPC_SCHEMAS.setCropThumbnail, [
        id,
        { ...rect, extra: 1 }
      ])
    ).toThrow(IpcValidationError)
  })

  it('文件夹改名 trim 后不能为空；锁定口令不能为空', () => {
    expect(
      validateIpcArgs('photos:renamePhotoFolder', PHOTO_IPC_SCHEMAS.renamePhotoFolder, [
        id,
        '  旅行  '
      ])
    ).toEqual([id, '旅行'])
    expect(() =>
      validateIpcArgs('photos:renamePhotoFolder', PHOTO_IPC_SCHEMAS.renamePhotoFolder, [id, '   '])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:lockSetPassword', PHOTO_IPC_SCHEMAS.lockSetPassword, [''])
    ).toThrow(IpcValidationError)
  })

  it('校验错误只带字段名/规则，不回显原始入参', () => {
    const secret = 'super-secret-password'
    try {
      validateIpcArgs('photos:lockVerify', PHOTO_IPC_SCHEMAS.lockVerify, [12345])
      expect.unreachable('应当抛错')
    } catch (error) {
      const msg = (error as Error).message
      expect(msg).toContain('IPC_INVALID_ARGS photos:lockVerify')
      expect(msg).not.toContain(String(secret))
      expect(msg).not.toContain('12345')
    }
  })

  it('媒体工具箱：后台任务只收库内 uuid 与严格参数对象，越界/未知字段/路径拒绝', () => {
    const validCompress = {
      tool: 'image-compress',
      ids: [id],
      options: { format: 'webp', quality: 80, maxEdge: 1920 }
    }
    expect(
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [validCompress])
    ).toEqual([validCompress])
    expect(
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'privacy-clean', ids: [id] }
      ])
    ).toHaveLength(1)
    expect(
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        {
          tool: 'video-to-gif',
          ids: [id],
          options: { fps: 12, width: 480, startSeconds: 0, durationSeconds: 5 }
        }
      ])
    ).toHaveLength(1)
    expect(
      validateIpcArgs('photos:mediaToolCancel', PHOTO_IPC_SCHEMAS.mediaToolCancel, [id])
    ).toEqual([id])
    expect(validateIpcArgs('photos:mediaToolList', PHOTO_IPC_SCHEMAS.mediaToolList, [])).toEqual([])
    expect(
      validateIpcArgs('photos:mediaToolCapabilities', PHOTO_IPC_SCHEMAS.mediaToolCapabilities, [])
    ).toEqual([])
    expect(
      validateIpcArgs('photos:mediaToolProbeExiftool', PHOTO_IPC_SCHEMAS.mediaToolProbeExiftool, [])
    ).toEqual([])
    expect(
      validateIpcArgs('photos:mediaToolPickExiftool', PHOTO_IPC_SCHEMAS.mediaToolPickExiftool, [])
    ).toEqual([])
    expect(
      validateIpcArgs(
        'photos:mediaToolSetExiftoolPath',
        PHOTO_IPC_SCHEMAS.mediaToolSetExiftoolPath,
        ['C:/Tools/exiftool.exe']
      )
    ).toEqual(['C:/Tools/exiftool.exe'])
    expect(
      validateIpcArgs(
        'photos:mediaToolSetExiftoolPath',
        PHOTO_IPC_SCHEMAS.mediaToolSetExiftoolPath,
        ['']
      )
    ).toEqual([''])
    expect(() =>
      validateIpcArgs(
        'photos:mediaToolSetExiftoolPath',
        PHOTO_IPC_SCHEMAS.mediaToolSetExiftoolPath,
        ['C:/Tools/exiftool.exe\nmalicious']
      )
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs(
        'photos:mediaToolSetExiftoolPath',
        PHOTO_IPC_SCHEMAS.mediaToolSetExiftoolPath,
        ['x'.repeat(1001)]
      )
    ).toThrow(IpcValidationError)

    // 不接受任意路径 / 非 uuid / 空 id 列表
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'privacy-clean', ids: ['C:/secret/a.jpg'] }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'privacy-clean', ids: [] }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolCancel', PHOTO_IPC_SCHEMAS.mediaToolCancel, ['not-a-uuid'])
    ).toThrow(IpcValidationError)
    // 越界与未知字段
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'image-compress', ids: [id], options: { format: 'webp', quality: 101 } }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        {
          tool: 'image-compress',
          ids: [id],
          options: { format: 'webp', quality: 80, outPath: 'x.webp' }
        }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'video-compress', ids: [id], options: { codec: 'av1', crf: 23 } }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'extract-frame', ids: [id], options: { timeSeconds: -1, format: 'jpg' } }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'video-to-gif', ids: [id], options: { fps: 10, width: 480, durationSeconds: 61 } }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'image-compress', ids: [id] }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'unknown', ids: [id] }
      ])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:mediaToolStart', PHOTO_IPC_SCHEMAS.mediaToolStart, [
        { tool: 'image-compress', ids: [id], options: { format: 'webp', quality: 80 }, extra: 1 }
      ])
    ).toThrow(IpcValidationError)
  })

  it('高危通道覆盖数不少于 10 个', () => {
    expect(Object.keys(PHOTO_IPC_SCHEMAS).length).toBeGreaterThanOrEqual(10)
  })

  it('分页请求：view 枚举 / limit 1..500 / filters 透传，越界与未知字段拒绝', () => {
    const req = {
      view: 'all',
      sort: 'imported',
      desc: true,
      limit: 500,
      filters: { kinds: ['image'] }
    }
    expect(validateIpcArgs('photos:getPage', PHOTO_IPC_SCHEMAS.getPage, [req])).toEqual([req])
    expect(() =>
      validateIpcArgs('photos:getPage', PHOTO_IPC_SCHEMAS.getPage, [{ view: 'nope' }])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:getPage', PHOTO_IPC_SCHEMAS.getPage, [{ view: 'all', limit: 0 }])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:getPage', PHOTO_IPC_SCHEMAS.getPage, [{ view: 'all', limit: 501 }])
    ).toThrow(IpcValidationError)
    expect(() =>
      validateIpcArgs('photos:getPage', PHOTO_IPC_SCHEMAS.getPage, [{ view: 'all', where: '1=1' }])
    ).toThrow(IpcValidationError)
  })
})

describe('I-07 · 未显式 schema 通道的参数个数兜底', () => {
  it('按 handler 形参个数推导上限；rest 形参不设限', () => {
    expect(declaredMaxArgs((_event: unknown, a: string, b?: number) => [a, b], true)).toBe(2)
    expect(declaredMaxArgs((a: string, b: string) => [a, b])).toBe(2)
    expect(declaredMaxArgs((...args: unknown[]) => args)).toBeNull()
  })

  it('带默认值/单形参箭头/对象方法简写都按源码数形参（不依赖 fn.length）', () => {
    // fn.length 对默认值形参不计：(_e, a, b = 1) 的 length 是 2，按源码数应为 3 → 上限 2
    const withDefault = (_event: unknown, a: string, b = 1): [string, number] => [a, b]
    expect(declaredMaxArgs(withDefault, true)).toBe(2)
    const single = (_e: unknown): unknown => _e
    expect(declaredMaxArgs(single)).toBe(1)
    const obj = {
      handle(_e: unknown, x: string, y: number): [string, number] {
        return [x, y]
      }
    }
    expect(declaredMaxArgs(obj.handle, true)).toBe(2)
    const destructured = (_e: unknown, { a, b }: { a: number; b: number }): number => a + b
    expect(declaredMaxArgs(destructured, true)).toBe(1)
  })

  it('多余实参拒绝，正常实参原样返回', () => {
    expect(validateIpcArity('demo:one', 1, ['x'])).toEqual(['x'])
    expect(() => validateIpcArity('demo:one', 1, ['x', 'extra'])).toThrow(IpcValidationError)
  })
})
