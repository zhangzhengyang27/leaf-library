import { describe, it, expect } from 'vitest'
import {
  bookmarkTitleOf,
  getAssetFileVisual,
  isAnimatedCoverAsset,
  isBitmapImageAsset,
  isAudioAsset,
  isBookmarkAsset,
  isFontAsset,
  isImageAsset,
  isOfficeDocAsset,
  isTextualAsset,
  isThumbableAsset,
  isVideoAsset,
  selectionCapabilitiesOf
} from '../assetVisuals'

describe('assetVisuals · 文件类型图标映射', () => {
  it('按 kind 给出图片/视频/音频/字体/书签图标', () => {
    expect(getAssetFileVisual({ kind: 'image', fileName: 'photo.png' })).toMatchObject({
      category: 'image',
      icon: 'ic-file-image'
    })
    expect(getAssetFileVisual({ kind: 'video', fileName: 'clip.mp4' })).toMatchObject({
      category: 'video',
      icon: 'ic-file-video'
    })
    expect(getAssetFileVisual({ kind: 'audio', fileName: 'song.flac' })).toMatchObject({
      category: 'audio',
      icon: 'ic-file-audio'
    })
    expect(getAssetFileVisual({ kind: 'font', fileName: 'font.ttf' })).toMatchObject({
      category: 'font',
      icon: 'ic-file-type'
    })
    expect(getAssetFileVisual({ kind: 'bookmark', fileName: 'a.png' })).toMatchObject({
      category: 'bookmark',
      icon: 'ic-bookmark'
    })
  })

  it('非位图图片 kind 按扩展名细分 PDF / 设计稿，不再统一显示图片', () => {
    expect(getAssetFileVisual({ kind: 'image', fileName: 'report.pdf' })).toEqual({
      category: 'pdf',
      icon: 'ic-file-text',
      label: 'PDF'
    })
    expect(getAssetFileVisual({ kind: 'image', fileName: 'design.psd' })).toEqual({
      category: 'design',
      icon: 'ic-file-design',
      label: 'PSD'
    })
    expect(getAssetFileVisual({ kind: 'image', fileName: 'poster.ai' })).toEqual({
      category: 'design',
      icon: 'ic-file-design',
      label: 'AI'
    })
    expect(getAssetFileVisual({ kind: 'image', fileName: 'vector.eps' })).toEqual({
      category: 'design',
      icon: 'ic-file-design',
      label: 'EPS'
    })
    expect(getAssetFileVisual({ kind: 'image', fileName: 'shot.png' })).toEqual({
      category: 'image',
      icon: 'ic-file-image',
      label: '图片'
    })
  })

  it('文件类素材按扩展名细分语义图标', () => {
    const cases: Array<[string, string, string]> = [
      ['notes.md', 'markdown', 'ic-file-text'],
      ['run.ps1', 'script', 'ic-file-terminal'],
      ['deploy.sh', 'script', 'ic-file-terminal'],
      ['bundle.zip', 'archive', 'ic-file-archive'],
      ['Dockerfile', 'config', 'ic-file-cog'],
      ['.env.local', 'config', 'ic-file-cog'],
      ['main.ts', 'code', 'ic-file-code'],
      ['report.xlsx', 'spreadsheet', 'ic-file-spreadsheet'],
      ['deck.pptx', 'presentation', 'ic-presentation'],
      ['spec.docx', 'document', 'ic-file-text'],
      ['spec.pdf', 'pdf', 'ic-file-text'],
      ['helper.dll', 'executable', 'ic-binary'],
      ['连接共享磁盘.inetloc', 'shortcut', 'ic-link'],
      ['unknown.xyz', 'unknown', 'ic-file']
    ]
    for (const [fileName, category, icon] of cases) {
      expect(getAssetFileVisual({ kind: 'file', fileName })).toMatchObject({ category, icon })
    }
  })
})

describe('assetVisuals · 书签标题', () => {
  it('去掉扩展名、抓取时间戳与随机短哈希前缀', () => {
    expect(bookmarkTitleOf('1797478210370_fd899206_示例书签.png')).toBe('示例书签')
    expect(bookmarkTitleOf('1797478210370_纯标题.jpg')).toBe('纯标题')
    expect(bookmarkTitleOf('普通标题.png')).toBe('普通标题')
    expect(bookmarkTitleOf('')).toBe('')
  })
})

describe('assetVisuals · 能力判定', () => {
  const image = { kind: 'image', fileName: 'a.png' }
  const pdf = { kind: 'image', fileName: 'a.pdf' }
  const psd = { kind: 'image', fileName: 'a.psd' }
  const video = { kind: 'video', fileName: 'a.mp4' }
  const gif = { kind: 'image', fileName: 'a.gif' }
  const text = { kind: 'file', fileName: 'a.md' }
  const audio = { kind: 'audio', fileName: 'a.mp3' }
  const font = { kind: 'font', fileName: 'a.ttf' }
  const bookmark = { kind: 'bookmark', fileName: 'a.png' }
  const docx = { kind: 'file', fileName: 'a.docx' }
  const xlsx = { kind: 'file', fileName: 'a.xlsx' }
  const pdfDoc = { kind: 'file', fileName: 'a.pdf' }

  it('位图动作排除 PDF/AI/PSD', () => {
    expect(isBitmapImageAsset(image)).toBe(true)
    expect(isBitmapImageAsset(pdf)).toBe(false)
    expect(isBitmapImageAsset(psd)).toBe(false)
    expect(isBitmapImageAsset(video)).toBe(false)
  })

  it('缩略图与封面帧能力按类型区分', () => {
    expect(isThumbableAsset(image)).toBe(true)
    expect(isThumbableAsset(video)).toBe(true)
    expect(isThumbableAsset(text)).toBe(false)
    expect(isThumbableAsset(audio)).toBe(false)
    expect(isAnimatedCoverAsset(video)).toBe(true)
    expect(isImageAsset(image)).toBe(true)
    expect(isImageAsset(pdf)).toBe(true)
    expect(isImageAsset(video)).toBe(false)
    expect(isVideoAsset(video)).toBe(true)
    expect(isVideoAsset(image)).toBe(false)
    expect(isAnimatedCoverAsset(gif)).toBe(true)
    expect(isAnimatedCoverAsset(image)).toBe(false)
    expect(isTextualAsset(text)).toBe(true)
    expect(isTextualAsset(image)).toBe(false)
  })

  it('多选按全部满足取交集；混合类型隐藏类型专属动作', () => {
    expect(selectionCapabilitiesOf([image, gif])).toMatchObject({
      allImages: true,
      allBitmapImages: true,
      allRefreshable: true,
      allThumbable: true,
      allVideoOrGif: false,
      allTextual: false,
      singleThumbable: false
    })
    expect(selectionCapabilitiesOf([image, text])).toMatchObject({
      allImages: false,
      allBitmapImages: false,
      allRefreshable: false,
      allThumbable: false,
      allTextual: false
    })
    expect(selectionCapabilitiesOf([text])).toMatchObject({
      allImages: false,
      allRefreshable: false,
      allThumbable: false,
      allTextual: true
    })
    expect(selectionCapabilitiesOf([])).toMatchObject({
      allImages: false,
      allBitmapImages: false,
      allRefreshable: false,
      allThumbable: false,
      allVideoOrGif: false,
      allTextual: false,
      singleThumbable: false
    })
    expect(selectionCapabilitiesOf([video])).toMatchObject({
      allVideoOrGif: true,
      singleThumbable: true
    })
  })

  it('音频/字体/书签/Office 专属能力只对单选生效', () => {
    expect(isAudioAsset(audio)).toBe(true)
    expect(isFontAsset(font)).toBe(true)
    expect(isBookmarkAsset(bookmark)).toBe(true)
    expect(isOfficeDocAsset(docx)).toBe(true)
    expect(isOfficeDocAsset(xlsx)).toBe(true)
    expect(isOfficeDocAsset(pdfDoc)).toBe(false)
    expect(selectionCapabilitiesOf([audio])).toMatchObject({
      singleAudio: true,
      singleFont: false,
      singleBookmark: false,
      singleOfficeDoc: false
    })
    expect(selectionCapabilitiesOf([font])).toMatchObject({ singleFont: true })
    expect(selectionCapabilitiesOf([bookmark])).toMatchObject({ singleBookmark: true })
    expect(selectionCapabilitiesOf([docx])).toMatchObject({ singleOfficeDoc: true })
    expect(selectionCapabilitiesOf([pdfDoc])).toMatchObject({ singleOfficeDoc: false })
    expect(selectionCapabilitiesOf([audio, audio])).toMatchObject({
      singleAudio: false,
      allAudio: true,
      allFonts: false
    })
    expect(selectionCapabilitiesOf([font, font])).toMatchObject({ allFonts: true })
    expect(selectionCapabilitiesOf([bookmark, bookmark])).toMatchObject({ allBookmarks: true })
    expect(selectionCapabilitiesOf([docx, xlsx])).toMatchObject({ allOfficeDocs: true })
    expect(selectionCapabilitiesOf([docx, pdfDoc])).toMatchObject({ allOfficeDocs: false })
    expect(selectionCapabilitiesOf([docx, bookmark])).toMatchObject({
      singleOfficeDoc: false,
      singleBookmark: false,
      allOfficeDocs: false,
      allBookmarks: false
    })
  })
})
