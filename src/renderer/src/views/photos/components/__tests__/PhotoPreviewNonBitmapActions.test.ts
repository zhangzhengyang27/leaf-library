// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PhotoPreview from '../PhotoPreview.vue'
import type { Photo } from '../../../../types/photo'

/**
 * 预览工具栏的位图动作裁剪：PDF/AI/PSD/PSB/EPS 以 image kind 入库，
 * 但不是位图，不能出现 AI 编辑 / 裁切封面 / A/B 对比；普通位图仍需保留。
 */

const photo = (fileName: string, kind: Photo['kind'] = 'image'): Photo =>
  ({
    id: `id-${fileName}`,
    fileName,
    filePath: `/tmp/${fileName}`,
    kind,
    folderId: null,
    tagIds: [],
    tags: [],
    thumbStatus: 1,
    createdAt: 0,
    importedAt: 0,
    fileSize: 1024
  }) as unknown as Photo

const mountPreview = (
  current: Photo,
  others: Photo[] = [photo('other.png')]
): ReturnType<typeof mount> =>
  mount(PhotoPreview, {
    props: { photo: current, photos: [current, ...others] },
    global: { plugins: [createPinia()], stubs: { PluginSandbox: true } }
  })

const AI_EDIT_TITLE = 'AI 编辑（抠图 / 放大 / 擦除，外部工具）'
const CROP_TITLE = '裁切封面…（非破坏，可恢复）'
const COMPARE_TITLE = 'A/B 对比（并排 / 叠加）'

beforeEach(() => {
  // 与 PhotoPreviewVideoFallback 同款兜底：组件挂载会打各种 IPC
  const anyApi = new Proxy(
    {},
    {
      get: (_t, key) =>
        key === 'then' ? undefined : Object.assign(async () => null, { [String(key)]: null })
    }
  )
  Object.defineProperty(window, 'api', { configurable: true, value: anyApi })
})

describe('预览工具栏 · 非位图不出现位图动作', () => {
  it.each(['design.psd', 'big.psb', 'vector.eps', 'report.pdf', 'poster.ai'])(
    '%s 隐藏 AI 编辑 / 裁切封面 / A/B 对比',
    (fileName) => {
      const w = mountPreview(photo(fileName))
      expect(w.find(`button[title="${AI_EDIT_TITLE}"]`).exists()).toBe(false)
      expect(w.find(`button[title="${CROP_TITLE}"]`).exists()).toBe(false)
      expect(w.find(`button[title="${COMPARE_TITLE}"]`).exists()).toBe(false)
      w.unmount()
    }
  )

  it('普通位图仍保留 AI 编辑 / 裁切封面 / A/B 对比', () => {
    const w = mountPreview(photo('shot.png'))
    expect(w.find(`button[title="${AI_EDIT_TITLE}"]`).exists()).toBe(true)
    expect(w.find(`button[title="${CROP_TITLE}"]`).exists()).toBe(true)
    expect(w.find(`button[title="${COMPARE_TITLE}"]`).exists()).toBe(true)
    w.unmount()
  })

  it('视频有自定义封面能力但不出位图动作', () => {
    const w = mountPreview(photo('clip.mp4', 'video'))
    expect(w.find(`button[title="${AI_EDIT_TITLE}"]`).exists()).toBe(false)
    expect(w.find(`button[title="${CROP_TITLE}"]`).exists()).toBe(false)
    expect(w.find(`button[title="${COMPARE_TITLE}"]`).exists()).toBe(false)
    expect(w.find('button[title="选择图片作为自定义缩略图"]').exists()).toBe(true)
    w.unmount()
  })
})
