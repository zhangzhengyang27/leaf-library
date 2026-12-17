// @vitest-environment happy-dom
/**
 * AppIcon · Lucide 兜底图标尺寸归一化。
 *
 * Eagle 24px 画布的图标实际墨迹约 16px；Lucide SVG 是满画布 24px，直接按声明尺寸渲染
 * 会让工具栏一排图标贴在一起。24px 及以上的 Lucide 图标必须收到 20px 视觉盒。
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import AppIcon from '../AppIcon.vue'

describe('AppIcon Lucide 尺寸归一化', () => {
  it('声明 24px 的 Lucide 图标按 20px 视觉盒渲染', () => {
    const w = mount(AppIcon, { props: { icon: 'ic-toolbar-plugin' } })
    const style = w.get('.eagle-icon').attributes('style') ?? ''
    expect(style).toContain('width: 20px')
    expect(style).toContain('height: 20px')
  })

  it('动态布局工具栏图标有真实资产（不再空白）', () => {
    const w = mount(AppIcon, { props: { icon: 'ic-toolbar-layout' } })
    const style = w.get('.eagle-icon').attributes('style') ?? ''
    expect(style).toContain('mask-image')
    expect(style).toContain('width: 20px')
  })

  it('显式 size 仍然优先', () => {
    const w = mount(AppIcon, { props: { icon: 'ic-toolbar-plugin', size: 14 } })
    const style = w.get('.eagle-icon').attributes('style') ?? ''
    expect(style).toContain('width: 14px')
  })
})
