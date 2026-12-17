/**
 * photos 空白区右键菜单（从 usePhotoContextMenu.ts 拆出）。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { MenuItem } from '@composables/useContextMenu'

export function openBlankContextMenuImpl(ctx: Record<string, any>, e: MouseEvent): void {
  const { filters, actions, clipboard, photoImport, selectAll, loadAll, menu } = ctx
  openBlankMenu(e)
  function openBlankMenu(e: MouseEvent): void {
    if (filters.isMapView.value || filters.isDuplicateView.value) return
    // 命中卡片（卡片自身菜单已开）或就地重命名输入框时跳过
    const target = e.target as HTMLElement | null
    if (target?.closest('[data-photo-id], .photo-item, [data-rename-input]')) return
    const items: MenuItem[] = [
      { key: 'new-folder', label: '新建文件夹', icon: 'context-menu/ic-folder-new-folder' },
      { key: 'new-smart', label: '新增智能文件夹', icon: 'ic_smart-folder' },
      { key: 'd1', divider: true },
      { key: 'paste', label: '粘贴 ⌘V', icon: 'context-menu/ic-file-copy' },
      { key: 'd2', divider: true },
      { key: 'select-all', label: '全选 ⌘A', icon: 'batch-save-select-all' },
      { key: 'd3', divider: true },
      // ⌘R 已绑定「重命名」（对齐 Eagle），这里去掉 ⌘R 标注避免同一组合键两个语义
      { key: 'reload', label: '重新加载', icon: 'ic_refresh' }
    ]
    if (filters.activeFolder.value) {
      items.push(
        { key: 'd4', divider: true },
        {
          key: 'folder-settings',
          label: '打开文件夹设置…',
          icon: 'ic_cog'
        }
      )
    }
    menu.open(e.clientX, e.clientY, items, (key) => {
      if (key === 'new-folder') void actions.createFolderInline()
      else if (key === 'new-smart') actions.openSmartAlbumModal(null)
      else if (key === 'paste') {
        // F1：有内部剪切态时 ⌘V = 粘贴移动，否则为文件导入
        if (clipboard.cutPhotoIds.value.length > 0) void clipboard.pasteMove()
        else void photoImport.pasteFromClipboard()
      } else if (key === 'select-all') selectAll(filters.flatDisplayPhotos.value.map((p) => p.id))
      else if (key === 'reload') void loadAll()
      else if (key === 'folder-settings')
        actions.openFolderSettings(filters.activeFolder.value?.id ?? null)
    })
  }
}
