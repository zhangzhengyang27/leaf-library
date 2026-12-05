import { describe, expect, it } from 'vitest'
import { INSPECTOR_SECTIONS, moveSection, normalizeSectionOrder } from '../inspectorSectionOrder'

describe('G-12 检查器区块顺序', () => {
  it('损坏/重复/未知值被剔除，新块自动补到末尾', () => {
    expect(normalizeSectionOrder(null)).toEqual([...INSPECTOR_SECTIONS])
    expect(normalizeSectionOrder(['plugin', 'plugin', 'nope', 'info'])).toEqual([
      'plugin',
      'info',
      'exif',
      'ocr',
      'docText',
      'analysis'
    ])
  })

  it('拖到目标块之前，其余顺序保持不变', () => {
    expect(moveSection(INSPECTOR_SECTIONS, 'plugin', 'info')).toEqual([
      'plugin',
      'info',
      'exif',
      'ocr',
      'docText',
      'analysis'
    ])
    expect(moveSection(INSPECTOR_SECTIONS, 'info', 'analysis')).toEqual([
      'exif',
      'ocr',
      'docText',
      'info',
      'analysis',
      'plugin'
    ])
  })

  it('非法拖拽（原地/未知目标）返回原顺序副本', () => {
    expect(moveSection(INSPECTOR_SECTIONS, 'info', 'info')).toEqual([...INSPECTOR_SECTIONS])
    expect(
      moveSection(INSPECTOR_SECTIONS, 'info', 'missing' as (typeof INSPECTOR_SECTIONS)[number])
    ).toEqual([...INSPECTOR_SECTIONS])
  })
})
