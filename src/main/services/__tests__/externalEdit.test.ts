import { describe, expect, it } from 'vitest'
import {
  buildExternalEditArgs,
  EXTERNAL_EDIT_PRESETS,
  listExternalEditors
} from '../ExternalEditService'

describe('E-22 外部 AI 编辑器', () => {
  it('三个预设齐全：抠图/放大/擦除', () => {
    expect(EXTERNAL_EDIT_PRESETS.map((p) => p.id)).toEqual(['rembg', 'upscale', 'erase'])
  })

  it('参数逐项传递，不拼 shell（路径含空格也安全）', () => {
    const input = '/tmp/图 1.png'
    const output = '/tmp/out 1.png'
    expect(buildExternalEditArgs(EXTERNAL_EDIT_PRESETS[0], input, output)).toEqual([
      'i',
      input,
      output
    ])
    expect(buildExternalEditArgs(EXTERNAL_EDIT_PRESETS[1], input, output)).toEqual([
      '-i',
      input,
      '-o',
      output,
      '-s',
      '2'
    ])
    expect(buildExternalEditArgs(EXTERNAL_EDIT_PRESETS[2], input, output)).toContain('--model=lama')
  })

  it('未安装时 available=false 且带安装提示，不抛', async () => {
    const list = await listExternalEditors()
    expect(list).toHaveLength(3)
    for (const item of list) {
      expect(typeof item.available).toBe('boolean')
      expect(item.hint.length).toBeGreaterThan(5)
    }
  })

  it('探测结果有缓存：同一 bin 连续两次调用结果一致', async () => {
    const first = await listExternalEditors()
    const second = await listExternalEditors()
    expect(second).toEqual(first)
  })
})
