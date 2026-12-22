// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Photo } from '../../../types/photo'
import { selectionCapabilitiesOf } from '@shared/assetVisuals'
import { useToast } from '@composables/useToast'
import { useDialogs } from '../composables/useDialogs'
import {
  BULK_INSTALL_FONT_LIMIT,
  BULK_OPEN_BOOKMARK_LIMIT,
  buildTypeSpecificMenuItems,
  handleTypeSpecificMenuAction
} from '../photoContextMenuTypeActions'

function makePhoto(overrides: Partial<Photo> & { id: string }): Photo {
  return {
    filePath: `/tmp/${overrides.id}`,
    fileName: overrides.id,
    fileSize: 1000,
    createdAt: 0,
    importedAt: 0,
    modifiedAt: 0,
    tags: [],
    isFavorite: false,
    dateSection: '2026-09-01',
    rating: 0,
    source: 'manual',
    thumbStatus: 1,
    kind: 'file',
    ...overrides
  }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 测试夹具类型由实现推导
const itemsFor = (photos: Photo[]) =>
  buildTypeSpecificMenuItems(photos, selectionCapabilitiesOf(photos))

describe('photoContextMenuTypeActions · 菜单构建', () => {
  it('单选音频/字体/书签/Office 展示单文件动作', () => {
    const audio = makePhoto({ id: 'a.wav', kind: 'audio', durationMs: 7000 })
    expect(itemsFor([audio]).map((i) => i.key)).toEqual(['play-audio', 'copy-audio-duration'])

    const font = makePhoto({ id: 'f.ttf', kind: 'font' })
    expect(itemsFor([font]).map((i) => i.key)).toEqual(['install-font', 'copy-font-info'])

    const bookmark = makePhoto({
      id: 'b.png',
      kind: 'bookmark',
      sourceUrl: 'https://example.com/'
    })
    expect(itemsFor([bookmark]).map((i) => i.key)).toEqual([
      'open-bookmark',
      'copy-bookmark-url',
      'copy-bookmark-title'
    ])

    const doc = makePhoto({ id: 'd.docx', docText: '正文' })
    expect(itemsFor([doc]).map((i) => i.key)).toEqual(['copy-doc-text', 'extract-doc-text'])
  })

  it('纯类型多选展示批量动作，混合类型隐藏类型专属动作', () => {
    const a1 = makePhoto({ id: 'a1.wav', kind: 'audio', durationMs: 1000 })
    const a2 = makePhoto({ id: 'a2.wav', kind: 'audio' })
    const audioItems = itemsFor([a1, a2])
    expect(audioItems.map((i) => i.key)).toEqual(['copy-audio-durations'])
    expect(audioItems[0]).toMatchObject({ label: '复制时长（2 项）', disabled: false })
    expect(itemsFor([a2, a2]).map((i) => i.key)).toEqual(['copy-audio-durations'])
    expect(itemsFor([a2, a2])[0]).toMatchObject({ disabled: true })

    const f1 = makePhoto({ id: 'f1.ttf', kind: 'font' })
    const f2 = makePhoto({ id: 'f2.ttf', kind: 'font' })
    expect(itemsFor([f1, f2]).map((i) => i.key)).toEqual(['install-fonts', 'copy-font-infos'])

    const b1 = makePhoto({ id: 'b1.png', kind: 'bookmark' })
    const b2 = makePhoto({ id: 'b2.png', kind: 'bookmark' })
    expect(itemsFor([b1, b2]).map((i) => i.key)).toEqual(['copy-bookmark-titles'])
    const b3 = makePhoto({ id: 'b3.png', kind: 'bookmark', sourceUrl: 'https://example.com/' })
    const withUrl = itemsFor([b3, b2])
    expect(withUrl.map((i) => i.key)).toEqual(['open-bookmark-links', 'copy-bookmark-titles'])
    expect(withUrl[0]).toMatchObject({ label: '打开来源链接（1 项）' })

    const d1 = makePhoto({ id: 'd1.docx', docText: '一' })
    const d2 = makePhoto({ id: 'd2.docx', docText: '二' })
    expect(itemsFor([d1, d2]).map((i) => i.key)).toEqual(['copy-doc-texts', 'extract-doc-texts'])
    expect(itemsFor([d1, d2])[1]).toMatchObject({ label: '重新提取文档正文（2 项）' })
    const d3 = makePhoto({ id: 'd3.docx' })
    expect(itemsFor([d1, d3]).map((i) => i.key)).toEqual(['copy-doc-texts', 'extract-doc-texts'])
    expect(itemsFor([d1, d3])[0]).toMatchObject({ label: '复制文档正文（1 项）' })
    expect(itemsFor([d1, d3])[1]).toMatchObject({ label: '提取文档正文（2 项）' })

    expect(itemsFor([a1, f1])).toEqual([])
    expect(itemsFor([d1, b1])).toEqual([])
  })
})

describe('photoContextMenuTypeActions · 动作分发', () => {
  const copyText = vi.fn(async () => true)
  const retryAnalysis = vi.fn(async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true }))
  const setDocTextEnabled = vi.fn(async () => ({ enabled: true, pending: 0, pendingTotal: 0 }))
  const openPath = vi.fn(async () => true)
  const openExternal = vi.fn(async () => true)

  beforeEach(() => {
    copyText.mockClear()
    retryAnalysis.mockClear()
    setDocTextEnabled.mockClear()
    openPath.mockClear()
    openExternal.mockClear()
    useToast().items.splice(0)
    useDialogs().pendingConfirm.value = null
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        photos: { copyText, retryAnalysis, setDocTextEnabled },
        system: { openPath, openExternal }
      }
    })
  })

  it('播放音频透传自动播放标记', async () => {
    const photo = makePhoto({ id: 'a.wav', kind: 'audio' })
    const onPreviewPhoto = vi.fn()
    const handled = await handleTypeSpecificMenuAction({
      key: 'play-audio',
      photos: [photo],
      photo,
      loadAll: vi.fn(),
      onPreviewPhoto
    })
    expect(handled).toBe(true)
    expect(onPreviewPhoto).toHaveBeenCalledWith(photo, { autoplayAudio: true })
  })

  it('批量复制时长跳过无时长项并说明数量', async () => {
    const a1 = makePhoto({ id: 'a1.wav', kind: 'audio', durationMs: 7000 })
    const a2 = makePhoto({ id: 'a2.wav', kind: 'audio' })
    await handleTypeSpecificMenuAction({
      key: 'copy-audio-durations',
      photos: [a1, a2],
      photo: a1,
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(copyText).toHaveBeenCalledWith('a1.wav\t0:07')
  })

  it('单选书签可复制来源链接', async () => {
    const bookmark = makePhoto({
      id: 'b.png',
      kind: 'bookmark',
      sourceUrl: 'https://example.com/'
    })
    await handleTypeSpecificMenuAction({
      key: 'copy-bookmark-url',
      photos: [bookmark],
      photo: bookmark,
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(copyText).toHaveBeenCalledWith('https://example.com/')
    expect(useToast().items.some((t) => t.title === '已复制来源链接')).toBe(true)
  })

  it('多选批量打开书签先确认，并限制单次打开数量', async () => {
    const bookmarks = Array.from({ length: BULK_OPEN_BOOKMARK_LIMIT + 2 }, (_, i) =>
      makePhoto({
        id: `b${i}.png`,
        kind: 'bookmark',
        sourceUrl: `https://example.com/${i}`
      })
    )
    const handled = await handleTypeSpecificMenuAction({
      key: 'open-bookmark-links',
      photos: bookmarks,
      photo: bookmarks[0],
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(handled).toBe(true)
    expect(openExternal).not.toHaveBeenCalled()
    const confirm = useDialogs().pendingConfirm.value
    expect(confirm?.title).toBe('批量打开书签链接')
    expect(confirm?.confirmLabel).toBe(`打开 ${BULK_OPEN_BOOKMARK_LIMIT} 个`)
    expect(confirm?.body).toContain(`打开 ${BULK_OPEN_BOOKMARK_LIMIT} 个书签链接`)
    expect(confirm?.body).toContain(`最多打开前 ${BULK_OPEN_BOOKMARK_LIMIT} 个`)
    await useDialogs().runConfirmed()
    expect(openExternal).toHaveBeenCalledTimes(BULK_OPEN_BOOKMARK_LIMIT)
    expect(useToast().items.some((t) => t.title.includes('已打开'))).toBe(true)
  })

  it('多选批量安装字体先确认，并限制单次打开的字体文件数', async () => {
    const fonts = Array.from({ length: BULK_INSTALL_FONT_LIMIT + 2 }, (_, i) =>
      makePhoto({ id: `f${i}.ttf`, kind: 'font' })
    )
    await handleTypeSpecificMenuAction({
      key: 'install-fonts',
      photos: fonts,
      photo: fonts[0],
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(openPath).not.toHaveBeenCalled()
    const confirm = useDialogs().pendingConfirm.value
    expect(confirm?.title).toBe('批量安装字体')
    expect(confirm?.confirmLabel).toBe(`安装 ${BULK_INSTALL_FONT_LIMIT} 个`)
    expect(confirm?.body).toContain(`打开 ${BULK_INSTALL_FONT_LIMIT} 个字体文件`)
    expect(confirm?.body).toContain(`最多安装前 ${BULK_INSTALL_FONT_LIMIT} 个`)
    await useDialogs().runConfirmed()
    expect(openPath).toHaveBeenCalledTimes(BULK_INSTALL_FONT_LIMIT)
    expect(useToast().items.some((t) => t.title.includes('已打开'))).toBe(true)
  })

  it('批量复制书签标题逐行输出清理后的标题', async () => {
    const b1 = makePhoto({ id: '1797478210370_fd899206_示例书签.png', kind: 'bookmark' })
    const b2 = makePhoto({ id: '1797478210371_0123abcd_第二页.png', kind: 'bookmark' })
    await handleTypeSpecificMenuAction({
      key: 'copy-bookmark-titles',
      photos: [b1, b2],
      photo: b1,
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(copyText).toHaveBeenCalledWith('示例书签\n第二页')
  })

  it('批量复制文档正文只取已有正文并用分隔线拼接', async () => {
    const d1 = makePhoto({ id: 'd1.docx', docText: '第一段' })
    const d2 = makePhoto({ id: 'd2.docx', docText: '第二段' })
    const d3 = makePhoto({ id: 'd3.docx' })
    await handleTypeSpecificMenuAction({
      key: 'copy-doc-texts',
      photos: [d1, d2, d3],
      photo: d1,
      loadAll: vi.fn(),
      onPreviewPhoto: vi.fn()
    })
    expect(copyText).toHaveBeenCalledWith('第一段\n\n---\n\n第二段')
  })

  it('提取正文未开启时提供「启用并重试」，点击后开启并重试整批', async () => {
    retryAnalysis.mockResolvedValue({
      ok: false,
      error: '文档正文抽取未开启（设置 › 内容识别）'
    })
    const d1 = makePhoto({ id: 'd1.docx' })
    const d2 = makePhoto({ id: 'd2.docx' })
    const loadAll = vi.fn()
    await handleTypeSpecificMenuAction({
      key: 'extract-doc-texts',
      photos: [d1, d2],
      photo: d1,
      loadAll,
      onPreviewPhoto: vi.fn()
    })
    const toastItem = useToast().items.find((t) => t.title === '文档正文抽取未开启')
    expect(toastItem?.action?.label).toBe('启用并重试')
    retryAnalysis.mockResolvedValue({ ok: true })
    toastItem?.action?.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(setDocTextEnabled).toHaveBeenCalledWith(true)
    expect(retryAnalysis).toHaveBeenCalledTimes(4)
    expect(loadAll).toHaveBeenCalled()
  })
})
