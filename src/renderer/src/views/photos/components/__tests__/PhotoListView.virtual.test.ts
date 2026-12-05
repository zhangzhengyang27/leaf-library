// @vitest-environment happy-dom
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PhotoListView from '../PhotoListView.vue'
import type { Photo, PhotoSection } from '../../../../types/photo'

const makePhoto = (i: number): Photo =>
  ({
    id: `p-${i}`,
    filePath: `/lib/${i}.png`,
    fileName: `${i}.png`,
    fileSize: 1000,
    width: 100,
    height: 100,
    createdAt: 0,
    importedAt: 1_000_000 - i,
    modifiedAt: 0,
    isFavorite: false,
    rating: 0,
    tags: [],
    source: 'local',
    thumbStatus: 1,
    kind: 'image',
    dateSection: '2026-12-04'
  }) as Photo

const sections: PhotoSection[] = [
  { dateSection: '2026-12-04', photos: Array.from({ length: 1000 }, (_, i) => makePhoto(i)) }
]

function mountList(): ReturnType<typeof mount> {
  return mount(PhotoListView, {
    props: {
      sections,
      selectedSet: new Set<string>(),
      isSelectionMode: false,
      loading: false,
      mode: 'normal' as const,
      hasMore: false
    },
    global: {
      plugins: [createPinia()],
      stubs: { AssetThumb: true, FolderCard: true, AppIcon: true }
    }
  })
}

describe('PhotoListView · H-01 列表真虚拟滚动', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { preferences: { get: vi.fn(async () => undefined) } }
    })
  })

  it('千级素材只挂载视口附近的行', async () => {
    const wrapper = mountList()
    await flushPromises()
    const rendered = wrapper.findAll('.list-row').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
  })

  it('leaf:use-virtual-list=0 回滚到原有 300 行增量窗口', async () => {
    localStorage.setItem('leaf:use-virtual-list', '0')
    const wrapper = mountList()
    await flushPromises()
    expect(wrapper.findAll('.list-row').length).toBe(300)
  })

  it('G-11 点击模型与网格一致：无修饰替换选中，⌘/Ctrl 发 click-select', async () => {
    const wrapper = mountList()
    await flushPromises()
    const row = wrapper.find('.list-row')
    await row.trigger('click')
    expect(wrapper.emitted('marquee-select')?.[0]).toEqual([['p-0']])
    await row.trigger('click', { ctrlKey: true })
    expect(wrapper.emitted('click-select')?.[0]).toEqual([
      'p-0',
      { metaKey: false, ctrlKey: true, shiftKey: false }
    ])
  })
})
