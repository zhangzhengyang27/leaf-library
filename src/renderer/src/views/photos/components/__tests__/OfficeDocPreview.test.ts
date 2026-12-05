// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import OfficeDocPreview from '../OfficeDocPreview.vue'
import type { Photo } from '../../../../types/photo'

const photo = {
  id: 'p-office',
  fileName: 'proposal.docx',
  filePath: '/lib/proposal.docx',
  kind: 'file'
} as Photo

describe('F-03 OfficeDocPreview', () => {
  beforeEach(() => {
    vi.stubGlobal('api', undefined)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        photos: {
          officePreview: vi.fn(async () => ({
            ok: true,
            html: '<p>Hello <b>Leaf</b></p>',
            warnings: []
          }))
        }
      }
    })
  })

  it('加载后把清洗 HTML 放进 sandbox iframe', async () => {
    const wrapper = mount(OfficeDocPreview, { props: { photo } })
    await flushPromises()
    const frame = wrapper.find('iframe')
    expect(frame.exists()).toBe(true)
    expect(frame.attributes('sandbox')).toBe('')
    expect(frame.attributes('srcdoc')).toContain('Hello')
    expect(frame.attributes('srcdoc')).toContain('Leaf')
  })

  it('解析失败显示可读原因，不渲染 iframe', async () => {
    vi.mocked(window.api.photos.officePreview).mockResolvedValueOnce({
      ok: false,
      error: '文档受密码保护'
    })
    const wrapper = mount(OfficeDocPreview, { props: { photo } })
    await flushPromises()
    expect(wrapper.text()).toContain('文档受密码保护')
    expect(wrapper.find('iframe').exists()).toBe(false)
  })
})
