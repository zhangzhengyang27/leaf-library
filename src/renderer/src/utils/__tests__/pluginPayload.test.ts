import { describe, expect, it } from 'vitest'
import { filterPluginPayload } from '../pluginPayload'

const payload = {
  id: 'p1',
  fileName: 'a.png',
  kind: 'image',
  tags: ['私密'],
  description: '备注',
  cameraModel: 'X100V',
  gps: '31.2,121.4',
  text: '文件正文',
  textPreview: { text: '正文' }
}

describe('I-08 plugin payload permission filter', () => {
  it('无权限只留安全字段', () => {
    const out = filterPluginPayload(payload, []) as Record<string, unknown>
    expect(out.id).toBe('p1')
    expect(out.fileName).toBe('a.png')
    expect(out).not.toHaveProperty('tags')
    expect(out).not.toHaveProperty('description')
    expect(out).not.toHaveProperty('gps')
    expect(out).not.toHaveProperty('text')
    expect(out).not.toHaveProperty('textPreview')
  })

  it('read:selection 给完整选中摘要，但仍不给正文', () => {
    const out = filterPluginPayload(payload, ['read:selection']) as Record<string, unknown>
    expect(out.tags).toEqual(['私密'])
    expect(out.gps).toBe('31.2,121.4')
    expect(out).not.toHaveProperty('text')
  })

  it('read:file 给正文，但不给标签/备注/GPS', () => {
    const out = filterPluginPayload(payload, ['read:file']) as Record<string, unknown>
    expect(out.text).toBe('文件正文')
    expect(out.textPreview).toEqual({ text: '正文' })
    expect(out).not.toHaveProperty('tags')
    expect(out).not.toHaveProperty('description')
  })
})
