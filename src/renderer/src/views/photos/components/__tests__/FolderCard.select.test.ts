// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FolderCard from '../FolderCard.vue'
import type { PhotoFolder } from '@renderer/types/photo'

vi.mock('../../composables/useFolderCardActions', () => ({
  useFolderCardActions: () => ({
    openFolderView: vi.fn(),
    openFolderCardMenu: vi.fn(),
    dropPhotosToFolderCard: vi.fn()
  })
}))

const folder: PhotoFolder = {
  id: 'f1',
  name: '参考图',
  parentId: null,
  photoCount: 3,
  createdAt: 1,
  updatedAt: 1
}

describe('FolderCard B-12 选中修饰键', () => {
  it('单击透传 meta/ctrl/shift，选中高亮由 prop 决定', async () => {
    const wrapper = mount(FolderCard, { props: { folder, selected: true } })
    await wrapper.find('[data-folder-card]').trigger('click', {
      metaKey: true,
      ctrlKey: false,
      shiftKey: false
    })
    expect(wrapper.emitted('select')?.[0]).toEqual([
      'f1',
      { metaKey: true, ctrlKey: false, shiftKey: false }
    ])
    expect(wrapper.find('[data-folder-card]').classes().join(' ')).toContain('ring-brand-500')
  })
})
