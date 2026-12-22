// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PhotoListView from '../PhotoListView.vue'
import type { Photo, PhotoSection } from '../../../../types/photo'

function makePhoto(id: string, kind: Photo['kind'], fileName: string): Photo {
  return {
    id,
    filePath: `/lib/${fileName}`,
    fileName,
    fileSize: 1024,
    createdAt: 0,
    importedAt: 1_000_000,
    modifiedAt: 0,
    isFavorite: false,
    rating: 0,
    tags: [],
    source: 'local',
    thumbStatus: 1,
    kind,
    dateSection: '2026-12-17'
  }
}

const sections: PhotoSection[] = [
  {
    dateSection: '2026-12-17',
    photos: [
      makePhoto('md', 'file', 'notes.md'),
      makePhoto('audio', 'audio', 'speech.wav'),
      makePhoto('font', 'font', 'ProbeSans.ttf'),
      makePhoto('bookmark', 'bookmark', '示例书签.png'),
      makePhoto('psd', 'image', 'design.psd'),
      makePhoto('pdf', 'image', 'sample.pdf')
    ]
  }
]

describe('PhotoListView · 类型列与 assetVisuals 同口径', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { preferences: { get: vi.fn(async () => undefined) } }
    })
  })

  it('按文件语义展示图标与标签，而不是旧 KIND_LABELS / 旧图标', async () => {
    const wrapper = mount(PhotoListView, {
      props: {
        sections,
        selectedSet: new Set<string>(),
        isSelectionMode: false,
        loading: false,
        mode: 'normal',
        hasMore: false
      },
      global: {
        plugins: [createPinia()],
        stubs: {
          AssetThumb: true,
          FolderCard: true,
          AppIcon: { props: ['icon'], template: '<i :data-icon="icon" />' }
        }
      }
    })
    await flushPromises()
    expect(wrapper.findAll('.list-row')).toHaveLength(6)
    const text = wrapper.text()
    expect(text).toContain('Markdown')
    expect(text).toContain('音频')
    expect(text).toContain('字体')
    expect(text).toContain('书签')
    expect(text).toContain('PSD')
    expect(text).toContain('PDF')
    const icons = wrapper.findAll('[data-icon]').map((el) => el.attributes('data-icon'))
    expect(icons).toEqual(
      expect.arrayContaining([
        'ic-file-text',
        'ic-file-audio',
        'ic-file-type',
        'ic-bookmark',
        'ic-file-design'
      ])
    )
    expect(icons).not.toContain('ic_music')
    expect(icons).not.toContain('ic_film')
    expect(icons).not.toContain('ic_font-sans')
    expect(icons).not.toContain('ic_book')
  })
})
