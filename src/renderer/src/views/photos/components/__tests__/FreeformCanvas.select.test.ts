// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import FreeformCanvas from '../FreeformCanvas.vue'
import type { Photo } from '../../../../types/photo'

const photo = {
  id: 'p-1',
  filePath: '/lib/1.png',
  fileName: '1.png',
  fileSize: 1000,
  width: 100,
  height: 100,
  createdAt: 0,
  importedAt: 1,
  modifiedAt: 0,
  isFavorite: false,
  rating: 0,
  tags: [],
  source: 'local',
  thumbStatus: 1,
  kind: 'image',
  dateSection: '2026-12-04'
} as Photo

class ResizeObserverMock {
  observe(): void {
    void 0
  }
  unobserve(): void {
    void 0
  }
  disconnect(): void {
    void 0
  }
}

describe('FreeformCanvas · G-11 点击选择', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
    localStorage.clear()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        preferences: { get: vi.fn(async () => undefined) },
        photos: { saveFreeformPositions: vi.fn(async () => ({ ok: true })) }
      }
    })
  })

  it('无修饰单击与网格一致发 marquee-select；⌘ 单击发 click-select', async () => {
    const wrapper = mount(FreeformCanvas, {
      props: { photos: [photo], selectedSet: new Set<string>() },
      global: { plugins: [createPinia()], stubs: { AssetThumb: true } }
    })
    await nextTick()
    const item = wrapper.find('[data-photo-id="p-1"]')
    ;(item.element as HTMLElement).setPointerCapture = vi.fn()
    await item.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 10 }))
    await nextTick()
    expect(wrapper.emitted('marquee-select')?.[0]).toEqual([['p-1']])

    await item.trigger('pointerdown', {
      button: 0,
      clientX: 10,
      clientY: 10,
      pointerId: 2,
      metaKey: true
    })
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 10, metaKey: true }))
    await nextTick()
    expect(wrapper.emitted('click-select')?.[0]).toEqual([
      'p-1',
      { metaKey: true, ctrlKey: false, shiftKey: false }
    ])
  })
})
