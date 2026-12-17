/**
 * photos 右键菜单 · 素材类型专属动作。
 * 单选：单文件动作（播放音频 / 安装字体 / 打开书签 / 复制正文等）；
 * 纯类型多选：批量动作（批量复制时长 / 字体信息 / 书签标题 / 文档正文与批量提取正文）。
 * 混合类型继续由 selectionCapabilitiesOf 的「全部满足」取交集隐藏一次性动作。
 */
import type { Photo } from '../../types/photo'
import type { MenuItem } from '@composables/useContextMenu'
import { bookmarkTitleOf, type SelectionCapabilities } from '@shared/assetVisuals'
import { useToast } from '@composables/useToast'
import { getInstalledFontFamilies, isFamilyInstalled } from '../../utils/installedFonts'
import { fmtDuration } from './components/photoInspectorHelpers'
import { useDialogs } from './composables/useDialogs'

/** 批量动作单次上限：避免一次打开过多浏览器标签页/系统字体安装窗口。 */
export const BULK_OPEN_BOOKMARK_LIMIT = 10
export const BULK_INSTALL_FONT_LIMIT = 5

/** 按选择集能力构建类型专属菜单项（调用方负责在非空时补分隔线）。 */
export function buildTypeSpecificMenuItems(
  photos: readonly Photo[],
  caps: SelectionCapabilities
): MenuItem[] {
  const items: MenuItem[] = []
  const single = photos.length === 1 ? photos[0] : null
  const multi = photos.length > 1

  if (caps.singleAudio && single) {
    items.push(
      { key: 'play-audio', label: '播放音频', icon: 'player/ic-toolbar-play' },
      {
        key: 'copy-audio-duration',
        label: '复制时长',
        icon: 'context-menu/ic-filter-item-duration',
        disabled: !single.durationMs
      }
    )
  } else if (multi && caps.allAudio) {
    items.push({
      key: 'copy-audio-durations',
      label: `复制时长（${photos.length} 项）`,
      icon: 'context-menu/ic-filter-item-duration',
      disabled: !photos.some((p) => p.durationMs)
    })
  }

  if (caps.singleFont && single) {
    items.push(
      { key: 'install-font', label: '安装字体', icon: 'ic_download' },
      { key: 'copy-font-info', label: '复制字体信息', icon: 'context-menu/ic-filter-item-note' }
    )
  } else if (multi && caps.allFonts) {
    items.push(
      { key: 'install-fonts', label: `安装字体（${photos.length} 项）`, icon: 'ic_download' },
      {
        key: 'copy-font-infos',
        label: `复制字体信息（${photos.length} 项）`,
        icon: 'context-menu/ic-filter-item-note'
      }
    )
  }

  if (caps.singleBookmark && single) {
    if (single.sourceUrl) {
      items.push(
        { key: 'open-bookmark', label: '打开来源链接', icon: 'ic_earth' },
        { key: 'copy-bookmark-url', label: '复制来源链接', icon: 'ic-link' }
      )
    }
    items.push({
      key: 'copy-bookmark-title',
      label: '复制书签标题',
      icon: 'context-menu/ic-filter-item-note'
    })
  } else if (multi && caps.allBookmarks) {
    const withUrl = photos.filter((p) => Boolean(p.sourceUrl)).length
    if (withUrl > 0) {
      items.push({
        key: 'open-bookmark-links',
        label: `打开来源链接（${withUrl} 项）`,
        icon: 'ic_earth'
      })
    }
    items.push({
      key: 'copy-bookmark-titles',
      label: `复制书签标题（${photos.length} 项）`,
      icon: 'context-menu/ic-filter-item-note'
    })
  }

  if (caps.singleOfficeDoc && single) {
    if (single.docText) {
      items.push({
        key: 'copy-doc-text',
        label: '复制文档正文',
        icon: 'context-menu/ic-filter-item-note'
      })
    }
    items.push({
      key: 'extract-doc-text',
      label: single.docText ? '重新提取文档正文' : '提取文档正文',
      icon: 'ic_refresh'
    })
  } else if (multi && caps.allOfficeDocs) {
    const withText = photos.filter((p) => Boolean(p.docText?.trim())).length
    if (withText > 0) {
      items.push({
        key: 'copy-doc-texts',
        label: `复制文档正文（${withText} 项）`,
        icon: 'context-menu/ic-filter-item-note'
      })
    }
    items.push({
      key: 'extract-doc-texts',
      label: `${withText === photos.length ? '重新提取' : '提取'}文档正文（${photos.length} 项）`,
      icon: 'ic_refresh'
    })
  }

  return items
}

export interface TypeActionContext {
  key: string
  photos: Photo[]
  photo: Photo
  loadAll: () => Promise<unknown> | unknown
  onPreviewPhoto: (photo: Photo, options?: { autoplayAudio?: boolean }) => void
}

async function readFontInfoLines(photo: Photo, families: Set<string>): Promise<string[] | null> {
  try {
    const info = await window.api.photos.fontInfo(photo.filePath)
    if (!info?.familyName) return null
    const installed = isFamilyInstalled(families, info.familyName)
    return [
      `字体族：${info.familyName}`,
      info.subfamilyName ? `样式：${info.subfamilyName}` : '',
      info.fullName && info.fullName !== info.familyName ? `全名：${info.fullName}` : '',
      `安装状态：${installed ? '已安装' : '未安装'}`
    ].filter((line): line is string => Boolean(line))
  } catch {
    return null
  }
}

async function extractDocTexts(
  targets: Photo[],
  retrying: boolean,
  offerEnable: boolean,
  loadAll: TypeActionContext['loadAll']
): Promise<void> {
  const toast = useToast()
  let ok = 0
  let disabled = false
  let firstError = ''
  for (const target of targets) {
    const result = await window.api.photos.retryAnalysis(target.id, 'doc')
    if (result.ok) ok++
    else if (result.error?.includes('未开启')) disabled = true
    else if (!firstError) firstError = result.error ?? ''
  }

  if (ok > 0) {
    await loadAll()
    const failed = targets.length - ok
    if (targets.length === 1) {
      toast.success(retrying ? '已重新提交正文提取' : '已提交正文提取', {
        description: '提取完成后会自动更新文档正文'
      })
    } else {
      toast.success(`${retrying ? '已重新提交' : '已提交'} ${ok} 项正文提取`, {
        description: failed > 0 ? `另有 ${failed} 项提交失败` : '提取完成后会自动更新文档正文'
      })
    }
    return
  }

  if (disabled && offerEnable) {
    // 内容识别默认关闭：直接给可点击的开启入口，开启后对同一批目标重试
    toast.error('文档正文抽取未开启', {
      description: '开启「内容识别」后即可提取并复制文档正文',
      duration: 8000,
      action: {
        label: '启用并重试',
        onClick: () => {
          void (async () => {
            try {
              await window.api.photos.setDocTextEnabled(true)
              await extractDocTexts(targets, retrying, false, loadAll)
            } catch (error) {
              toast.error('提取文档正文失败', { description: (error as Error).message })
            }
          })()
        }
      }
    })
    return
  }

  toast.error('提取文档正文失败', {
    description: firstError || (disabled ? '文档正文抽取未开启' : '未知错误')
  })
}

/** 处理类型专属菜单 key；返回 false 表示不归本模块处理，交回主分发链。 */
export async function handleTypeSpecificMenuAction(ctx: TypeActionContext): Promise<boolean> {
  const { key, photo, loadAll, onPreviewPhoto } = ctx
  const photos = ctx.photos.length > 0 ? ctx.photos : [photo]
  const toast = useToast()

  if (key === 'play-audio') {
    onPreviewPhoto(photo, { autoplayAudio: true })
    return true
  }
  if (key === 'copy-audio-duration') {
    if (!photo.durationMs) {
      toast.warning('暂无时长信息', { description: '该音频未解析出可复制的时长' })
    } else {
      const text = fmtDuration(photo.durationMs)
      await window.api.photos.copyText(text)
      toast.success('已复制时长', { description: text })
    }
    return true
  }
  if (key === 'copy-audio-durations') {
    const entries = photos.flatMap((p) =>
      p.durationMs ? [`${p.fileName}\t${fmtDuration(p.durationMs)}`] : []
    )
    if (entries.length === 0) {
      toast.warning('暂无时长信息', { description: '所选音频未解析出可复制的时长' })
      return true
    }
    await window.api.photos.copyText(entries.join('\n'))
    const skipped = photos.length - entries.length
    if (skipped > 0) {
      toast.warning(`已复制 ${entries.length} 项时长`, { description: `${skipped} 项暂无时长信息` })
    } else {
      toast.success(`已复制 ${entries.length} 项时长`)
    }
    return true
  }

  if (key === 'install-font') {
    const ok = await window.api.system.openPath(photo.filePath)
    if (!ok) toast.error('打开字体文件失败', { description: '文件不存在或已被移动' })
    return true
  }
  if (key === 'install-fonts') {
    const targets = photos.slice(0, BULK_INSTALL_FONT_LIMIT)
    const skipped = photos.length - targets.length
    const body = [
      `将依次打开 ${targets.length} 个字体文件，由系统字体查看器/安装器处理。`,
      skipped > 0
        ? `已选 ${photos.length} 个字体，为避免一次弹出过多系统窗口，本次最多安装前 ${BULK_INSTALL_FONT_LIMIT} 个（跳过 ${skipped} 个）。`
        : `单次最多安装 ${BULK_INSTALL_FONT_LIMIT} 个，避免一次弹出过多系统窗口。`
    ].join('\n\n')
    useDialogs().requestConfirm(
      '批量安装字体',
      body,
      `安装 ${targets.length} 个`,
      async () => {
        let failed = 0
        for (const target of targets) {
          const ok = await window.api.system.openPath(target.filePath)
          if (!ok) failed++
        }
        const opened = targets.length - failed
        if (failed > 0) {
          toast.warning(`已打开 ${opened} 个字体文件`, {
            description: `${failed} 个无法打开${skipped > 0 ? `，另有 ${skipped} 个超出单次上限` : ''}`
          })
        } else if (skipped > 0) {
          toast.success(`已打开 ${opened} 个字体文件`, {
            description: `另有 ${skipped} 个超出单次上限未安装`
          })
        } else {
          toast.success(`已打开 ${opened} 个字体文件`)
        }
      }
    )
    return true
  }
  if (key === 'copy-font-info') {
    const families = await getInstalledFontFamilies()
    const lines = await readFontInfoLines(photo, families)
    if (!lines) {
      toast.error('读取字体信息失败', { description: '无法解析该字体文件' })
      return true
    }
    await window.api.photos.copyText(lines.join('\n'))
    const familyLine = lines.find((line) => line.startsWith('字体族：'))
    toast.success('已复制字体信息', { description: familyLine?.slice(4) })
    return true
  }
  if (key === 'copy-font-infos') {
    const families = await getInstalledFontFamilies()
    const blocks: string[] = []
    let failed = 0
    for (const target of photos) {
      const lines = await readFontInfoLines(target, families)
      if (!lines) {
        failed++
        continue
      }
      blocks.push([target.fileName, ...lines].join('\n'))
    }
    if (blocks.length === 0) {
      toast.error('读取字体信息失败', { description: '无法解析所选字体文件' })
      return true
    }
    await window.api.photos.copyText(blocks.join('\n\n'))
    if (failed > 0) {
      toast.warning(`已复制 ${blocks.length} 项字体信息`, { description: `${failed} 项读取失败` })
    } else {
      toast.success(`已复制 ${blocks.length} 项字体信息`)
    }
    return true
  }

  if (key === 'open-bookmark') {
    if (photo.sourceUrl) {
      const ok = await window.api.system.openExternal(photo.sourceUrl)
      if (!ok) toast.error('打开链接失败', { description: photo.sourceUrl })
    }
    return true
  }
  if (key === 'copy-bookmark-url') {
    if (photo.sourceUrl) {
      await window.api.photos.copyText(photo.sourceUrl)
      toast.success('已复制来源链接', { description: photo.sourceUrl })
    } else {
      toast.warning('暂无来源链接', { description: '该素材没有可复制的来源链接' })
    }
    return true
  }
  if (key === 'copy-bookmark-title') {
    const title = bookmarkTitleOf(photo.fileName)
    await window.api.photos.copyText(title)
    toast.success('已复制书签标题', { description: title })
    return true
  }
  if (key === 'open-bookmark-links') {
    const targets = photos.filter((p): p is Photo & { sourceUrl: string } => Boolean(p.sourceUrl))
    if (targets.length === 0) {
      toast.warning('没有可打开的书签链接', { description: '所选书签均无来源链接' })
      return true
    }
    const opened = targets.slice(0, BULK_OPEN_BOOKMARK_LIMIT)
    const skipped = targets.length - opened.length
    const body = [
      `将依次在默认浏览器打开 ${opened.length} 个书签链接。`,
      skipped > 0
        ? `已选 ${targets.length} 个带来源链接的书签，为避免一次打开过多标签页，本次最多打开前 ${BULK_OPEN_BOOKMARK_LIMIT} 个（跳过 ${skipped} 个）。`
        : `单次最多打开 ${BULK_OPEN_BOOKMARK_LIMIT} 个，避免一次打开过多标签页。`
    ].join('\n\n')
    useDialogs().requestConfirm('批量打开书签链接', body, `打开 ${opened.length} 个`, async () => {
      let failed = 0
      for (const target of opened) {
        const ok = await window.api.system.openExternal(target.sourceUrl)
        if (!ok) failed++
      }
      const okCount = opened.length - failed
      if (failed > 0) {
        toast.warning(`已打开 ${okCount} 个书签链接`, {
          description: `${failed} 个打开失败${skipped > 0 ? `，另有 ${skipped} 个超出单次上限` : ''}`
        })
      } else if (skipped > 0) {
        toast.success(`已打开 ${okCount} 个书签链接`, {
          description: `另有 ${skipped} 个超出单次上限未打开`
        })
      } else {
        toast.success(`已打开 ${okCount} 个书签链接`)
      }
    })
    return true
  }
  if (key === 'copy-bookmark-titles') {
    const titles = photos.map((p) => bookmarkTitleOf(p.fileName))
    await window.api.photos.copyText(titles.join('\n'))
    toast.success(`已复制 ${titles.length} 项书签标题`)
    return true
  }

  if (key === 'copy-doc-text') {
    if (photo.docText) {
      await window.api.photos.copyText(photo.docText)
      toast.success('已复制文档正文', { description: `${photo.docText.length} 字` })
    }
    return true
  }
  if (key === 'copy-doc-texts') {
    const withText = photos.filter((p) => Boolean(p.docText?.trim()))
    if (withText.length === 0) {
      toast.warning('所选文档暂无正文', { description: '请先提取文档正文' })
      return true
    }
    await window.api.photos.copyText(withText.map((p) => p.docText ?? '').join('\n\n---\n\n'))
    const skipped = photos.length - withText.length
    if (skipped > 0) {
      toast.success(`已复制 ${withText.length} 项文档正文`, {
        description: `另有 ${skipped} 项暂无正文`
      })
    } else {
      toast.success(`已复制 ${withText.length} 项文档正文`)
    }
    return true
  }
  if (key === 'extract-doc-text') {
    await extractDocTexts([photo], Boolean(photo.docText), true, loadAll)
    return true
  }
  if (key === 'extract-doc-texts') {
    const retrying = photos.length > 0 && photos.every((p) => Boolean(p.docText?.trim()))
    await extractDocTexts(photos, retrying, true, loadAll)
    return true
  }

  return false
}
