/**
 * PhotoPreview 文件级「更多」菜单与删除确认。
 */
import { useToast } from '@composables/useToast'
import type { MenuItem } from '@composables/useContextMenu'
import { isThumbableAsset } from '@shared/assetVisuals'
import type { Photo } from '../../../types/photo'
import { useDialogs } from '../composables/useDialogs'

export interface PhotoPreviewFileActionsEmit {
  (e: 'find-similar', photoId: string): void
  (e: 'delete', photoId: string): void
  (e: 'refresh'): void
}

export interface PhotoPreviewFileActionsDeps {
  props: { photo: Photo | null }
  emit: PhotoPreviewFileActionsEmit
  actions: {
    revealInFolder: (photos: Photo[]) => void
    exportSelected: (ids: string[]) => void
  }
  isRasterImage: { readonly value: boolean }
  openMenuAt: (x: number, y: number, items: MenuItem[], onPick: (key: string) => void) => void
  handleSetWallpaper: () => void
  openWallpaperMenu: (x: number, y: number) => void
  promptRename: (p: Photo, initial: string, title: string) => void
  openWithSystemApp: () => void
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function usePhotoPreviewFileActions(deps: PhotoPreviewFileActionsDeps) {
  const {
    props,
    emit,
    actions,
    isRasterImage,
    openMenuAt,
    handleSetWallpaper,
    openWallpaperMenu,
    promptRename,
    openWithSystemApp
  } = deps
  /** 文件级动作：网格右键菜单有，预览此前是死角（只能退出再回网格） */
  function openMoreMenu(event: MouseEvent): void {
    if (!props.photo) return
    const items: Array<{ key: string; label?: string; divider?: boolean }> = []
    if (isRasterImage.value) {
      items.push({ key: 'find-similar', label: '找相似' })
      items.push({ key: 'wallpaper', label: '设为壁纸（按屏适配）' })
      items.push({ key: 'wallpaper-mode', label: '壁纸适配方式…' })
      items.push({ key: 'd0', divider: true })
    }
    items.push(
      { key: 'rename', label: '重命名…' },
      ...(isThumbableAsset(props.photo) ? [{ key: 'xmp-read', label: '从 XMP 回读元数据' }] : []),
      { key: 'reveal', label: '在文件夹中显示' },
      { key: 'open', label: '用默认应用打开' },
      { key: 'copy-path', label: '复制文件路径' },
      { key: 'export', label: '导出…' },
      { key: 'd1', divider: true },
      { key: 'delete', label: '丢到回收站（仅移除记录）' }
    )
    openMenuAt(
      event.clientX,
      event.clientY,
      items,
      (key) => void onMorePick(key, { x: event.clientX, y: event.clientY })
    )
  }

  async function onMorePick(key: string, at: { x: number; y: number }): Promise<void> {
    const p = props.photo
    if (!p) return
    if (key === 'find-similar') emit('find-similar', p.id)
    else if (key === 'wallpaper') handleSetWallpaper()
    else if (key === 'wallpaper-mode') openWallpaperMenu(at.x, at.y)
    else if (key === 'rename') promptRename(p, p.fileName, '重命名')
    else if (key === 'xmp-read') {
      const r = await window.api.photos.applyXmpSidecars([p.id])
      if (r.updated > 0) {
        useToast().success('已从 XMP 回读元数据', {
          description: '评分、描述与关键词已合并；标签只增不删'
        })
        emit('refresh')
      } else if (r.missing > 0) {
        useToast().info('未找到同名 XMP', { description: '请确认原图旁有同名 .xmp 文件' })
      } else {
        useToast().error('XMP 回读失败', { description: '文件不可读或字段为空' })
      }
    } else if (key === 'reveal') actions.revealInFolder([p])
    else if (key === 'open') openWithSystemApp()
    else if (key === 'copy-path') {
      await window.api.photos.copyText(p.filePath)
      useToast().success('已复制文件路径')
    } else if (key === 'export') await actions.exportSelected([p.id])
    else if (key === 'delete') handleDelete()
  }

  const handleDelete = (): void => {
    if (!props.photo) return
    // D-008：原生 confirm → 应用内确认框（useDialogs，index.vue 挂载渲染）
    const { requestConfirm } = useDialogs()
    requestConfirm(
      '移除素材',
      `确定要从图片库中移除「${props.photo.fileName}」吗？\n\n注意：这只会从应用中移除记录（可在回收站恢复），不会删除您的本地文件。`,
      '移除',
      async () => {
        emit('delete', props.photo!.id)
      }
    )
  }

  return { openMoreMenu, onMorePick, handleDelete }
}
