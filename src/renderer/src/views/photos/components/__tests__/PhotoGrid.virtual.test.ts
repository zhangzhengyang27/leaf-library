// @vitest-environment happy-dom
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PhotoGrid from '../PhotoGrid.vue'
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

class ResizeObserverMock {
  private cb: ResizeObserverCallback
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb
  }
  observe(): void {
    this.cb([{ contentRect: { width: 1000 } } as ResizeObserverEntry], this as never)
  }
  unobserve(): void {
    void 0
  }
  disconnect(): void {
    void 0
  }
}

function mountGrid(layout: 'grid' | 'auto' | 'waterfall' = 'grid'): ReturnType<typeof mount> {
  return mount(PhotoGrid, {
    props: {
      sections,
      selectedSet: new Set<string>(),
      isSelectionMode: false,
      loading: false,
      layout,
      mode: 'normal' as const,
      hasMore: false
    },
    global: {
      plugins: [createPinia()],
      stubs: {
        HoverPreview: true,
        PhotoGridOverlay: true,
        CardMeta: true,
        FolderCard: true
      }
    }
  })
}

describe('PhotoGrid · H-01 网格真虚拟滚动', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
    localStorage.clear()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { preferences: { get: vi.fn(async () => undefined) } }
    })
  })

  it('千级素材只挂载视口附近的行，不把整池塞进 DOM', async () => {
    const wrapper = mountGrid()
    await flushPromises()
    const rendered = wrapper.findAll('.photo-item').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
  })

  it('自适应布局同样只挂载视口附近的行', async () => {
    const wrapper = mountGrid('auto')
    await flushPromises()
    const rendered = wrapper.findAll('.photo-item').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
  })

  it('瀑布流同样只挂载视口附近的卡片', async () => {
    const wrapper = mountGrid('waterfall')
    await flushPromises()
    const rendered = wrapper.findAll('.photo-item').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
  })

  it('leaf:use-virtual-grid=0 回滚到原有 300 张增量窗口', async () => {
    localStorage.setItem('leaf:use-virtual-grid', '0')
    const wrapper = mountGrid()
    await flushPromises()
    expect(wrapper.findAll('.photo-item').length).toBe(300)
  })

  it('G-11 点击模型：无修饰替换选中，⌘/Ctrl 发 click-select，Shift 连选', async () => {
    const wrapper = mountGrid()
    await flushPromises()
    const item = wrapper.find('.photo-item')
    await item.trigger('click')
    expect(wrapper.emitted('marquee-select')?.[0]).toEqual([['p-0']])
    await item.trigger('click', { metaKey: true })
    expect(wrapper.emitted('click-select')?.[0]).toEqual([
      'p-0',
      { metaKey: true, ctrlKey: false, shiftKey: false }
    ])
    await item.trigger('click', { shiftKey: true })
    expect(wrapper.emitted('click-select')?.[1]).toEqual([
      'p-0',
      { metaKey: false, ctrlKey: false, shiftKey: true }
    ])
  })
})
