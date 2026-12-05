// @vitest-environment happy-dom
/** G-09：统一骨架与失败态的渲染契约。 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LoadingSkeleton from '../LoadingSkeleton.vue'
import ErrorState from '../ErrorState.vue'

describe('G-09 LoadingSkeleton', () => {
  it('网格骨架按 count 渲染卡片并标记 aria-busy', () => {
    const w = mount(LoadingSkeleton, { props: { variant: 'grid', count: 4 } })
    expect(w.attributes('aria-busy')).toBe('true')
    expect(w.findAll('.animate-pulse')).toHaveLength(4)
  })

  it('列表/统计骨架使用各自形态', () => {
    expect(
      mount(LoadingSkeleton, { props: { variant: 'list', count: 3 } }).findAll('.animate-pulse')
    ).toHaveLength(3)
    expect(
      mount(LoadingSkeleton, { props: { variant: 'stats' } }).findAll('.animate-pulse')
    ).toHaveLength(7)
  })
})

describe('G-09 ErrorState', () => {
  it('展示错误说明并派发 retry', async () => {
    const w = mount(ErrorState, { props: { title: '统计加载失败', description: '数据库忙' } })
    expect(w.text()).toContain('统计加载失败')
    expect(w.text()).toContain('数据库忙')
    await w.get('button').trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
  })
})
