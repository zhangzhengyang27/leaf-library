/**
 * LibraryPanel · 右键菜单构建与动作分发（文件夹/快速访问/智能夹/资源库/回收站）。
 * 从 LibraryPanel.vue 拆出，通过 ctx 注入侧栏状态与动作，行为保持不变。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { MenuItem } from '@composables/useContextMenu'
import { useToast } from '@composables/useToast'
import type { TreeItem } from './libraryPanelModel'

export function useLibraryPanelMenus(ctx: Record<string, any>): {
  openFolderMenu: (item: TreeItem, e: MouseEvent) => void
  openQuickMenu: (item: TreeItem, e: MouseEvent) => void
  isDescendantAlbum: (targetId: string, albumId: string) => boolean
  moveSmartAlbum: (id: string, target: string | null) => void
  openSmartMenu: (item: TreeItem, e: MouseEvent) => void
  openLibraryMenu: (e: MouseEvent) => void
  openTrashMenu: (e: MouseEvent) => void
} {
  const {
    FOLDER_COLORS,
    FOLDER_ICON_EMOJIS,
    actions,
    activeLibraryName,
    applyFolderColor,
    cloneFolder,
    copyText,
    data,
    folderIncludesSubfolders,
    folderSort,
    healthOpen,
    historyOpen,
    isDescendantFolder,
    libraryList,
    menu,
    mergeProgress,
    moveFolder,
    openAutoTagDialog,
    openItem,
    quickAccessIds,
    reloadLibraries,
    requestConfirm,
    requestPrompt,
    setFolderSort,
    sortFolderList,
    switchToLibrary,
    toggleAllExpand,
    toggleExpand,
    toggleQuickAccess,
    toggleShowSubContent,
    toggleSiblingExpand,
    unlockedFolderIds
  } = ctx
  function openFolderMenu(item: TreeItem, e: MouseEvent): void {
    const fid = item.key.slice(7)
    const folder = data.folders.value.find((f) => f.id === fid)
    const hasPw = folder?.hasPassword === true
    const inQuick = quickAccessIds.value.has(fid)
    const otherLibs = libraryList.value.filter((l) => !l.active)
    const moveTargets: MenuItem[] = [
      {
        key: 'to-root',
        label: '移动到根目录',
        icon: 'context-menu/ic-folder-move',
        disabled: (folder?.parentId ?? null) === null
      },
      ...sortFolderList(data.folders.value)
        .filter((f) => f.id !== fid && !isDescendantFolder(fid, f.id))
        .map((f) => ({
          key: f.id,
          label: f.name,
          icon: 'context-menu/ic-search-scope-folder',
          disabled: (folder?.parentId ?? null) === f.id
        }))
    ]
    menu.open(
      e.clientX,
      e.clientY,
      [
        {
          key: 'new',
          label: '新增文件夹',
          icon: 'context-menu/ic-folder-new-folder',
          shortcut: '⌘⇧N'
        },
        {
          key: 'new-sub',
          label: '新增子文件夹',
          icon: 'context-menu/ic-folder-new-sub-folder',
          shortcut: '⌥N'
        },
        {
          key: 'move',
          label: '移动文件夹',
          icon: 'context-menu/ic-folder-move',
          children: moveTargets
        },
        { key: 'd0', divider: true },
        {
          key: 'quick',
          label: inQuick ? '从"快速访问"移除' : '添加至"快速访问"',
          icon: 'context-menu/ic-favorite-add'
        },
        { key: 'd1', divider: true },
        { key: 'rename', label: '重命名', icon: 'context-menu/ic-rename', shortcut: '⌘R' },
        { key: 'copy-link', label: '复制链接', icon: 'context-menu/ic-folder-copy-link' },
        {
          key: 'auto-tag',
          label: '设置自动标签',
          icon: 'context-menu/ic-folder-auto-tag',
          shortcut: '⌘⇧R'
        },
        {
          key: 'password',
          label: '密码保护',
          icon: 'context-menu/ic-password',
          children: [
            {
              key: 'pw-set',
              label: hasPw ? '更改密码' : '设置密码',
              icon: 'context-menu/ic-password'
            },
            {
              key: 'pw-remove',
              label: '移除密码',
              icon: 'context-menu/ic-file-remove-folder',
              disabled: !hasPw
            }
          ]
        },
        {
          key: 'sort',
          label: '排列',
          icon: 'context-menu/ic-order-by',
          children: (['custom', 'name', 'created', 'modified'] as const).map((mode) => ({
            key: mode,
            label: {
              custom: '自定义',
              name: '名称',
              created: '添加日期',
              modified: '修改日期'
            }[mode],
            checked: folderSort.value === mode
          }))
        },
        { key: 'd2', divider: true },
        { key: 'expand-this', label: '展开/收起文件夹', icon: 'context-menu/ic-expand' },
        {
          key: 'expand-siblings',
          label: '展开/收起同阶层文件夹',
          icon: 'context-menu/ic-expand-same'
        },
        {
          key: 'expand-all',
          label: '展开/收起所有文件夹',
          icon: 'context-menu/ic-expand-all',
          shortcut: '/'
        },
        { key: 'd3', divider: true },
        { key: 'clone', label: '克隆', icon: 'context-menu/ic-clone' },
        { key: 'd4', divider: true },
        {
          key: 'export',
          label: '导出...',
          icon: 'context-menu/ic-export',
          children: [
            {
              key: 'do',
              label: '导出为文件夹',
              icon: 'context-menu/ic-export-computer'
            }
          ]
        },
        {
          key: 'add-lib',
          label: '添加至其它资源库...',
          icon: 'context-menu/ic-folder-add-to',
          children:
            otherLibs.length > 0
              ? otherLibs.map((l) => ({ key: l.id, label: l.name }))
              : [{ key: 'none', label: '没有其它资源库', disabled: true }]
        },
        { key: 'd5', divider: true },
        {
          key: 'show-sub',
          label: '在父文件夹显示子文件夹内容',
          icon: 'context-menu/ic-folder-show-sub-folder-content',
          checked: folderIncludesSubfolders(fid)
        },
        {
          key: 'folder-icon',
          label: '文件夹图标',
          icon: 'context-menu/ic-emoji',
          grid: true,
          children: [
            {
              key: '__none',
              label: '无图标',
              icon: 'context-menu/ic-folder-remove',
              checked: !folder?.icon
            },
            ...FOLDER_ICON_EMOJIS.map((em) => ({
              key: em,
              label: em,
              checked: folder?.icon === em
            }))
          ]
        },
        { key: 'colors', colors: FOLDER_COLORS },
        { key: 'd6', divider: true },
        {
          key: 'delete',
          label: '删除文件夹',
          icon: 'context-menu/ic-folder-remove',
          shortcut: '⌘⌫',
          danger: true
        }
      ],
      (key) => {
        if (key.startsWith('color:folder-icon:')) {
          const dotKey = key.split(':')[2]
          const hex = FOLDER_COLORS.find((c) => c.key === dotKey)?.hex ?? ''
          applyFolderColor(fid, hex === '#e8e8e8' ? '' : hex)
          return
        }
        if (key.startsWith('sub:move:')) {
          const child = key.slice('sub:move:'.length)
          moveFolder(fid, child === 'to-root' ? null : child)
          return
        }
        if (key === 'quick') {
          toggleQuickAccess(fid)
          useToast().success(
            quickAccessIds.value.has(fid) ? '已添加至快速访问' : '已从快速访问移除'
          )
          return
        }
        if (key === 'copy-link') {
          void copyText(`leaf://folder/${fid}`).then((ok) =>
            ok
              ? useToast().success('链接已复制', { description: `leaf://folder/${fid}` })
              : useToast().error('复制失败')
          )
          return
        }
        if (key === 'auto-tag') {
          openAutoTagDialog(fid)
          return
        }
        if (key === 'sub:password:pw-set') {
          if (!hasPw) {
            requestPrompt({
              title: '设置文件夹密码',
              label: '输入文件夹密码',
              initialValue: '',
              confirmLabel: '保存',
              onSubmit: async (pw) => {
                if (!pw) return
                await window.api.photos.setFolderPassword(fid, pw)
                await data.loadFolders()
                useToast().success('文件夹密码已设置', { description: '打开该文件夹需输入密码' })
              }
            })
            return
          }
          // 已加密：主进程要求先验旧密码（审查 P2-4），故两步收密码。
          // 第二个 prompt 必须等当前这个走完 submit 后再开——UPromptModal 在
          // onSubmit resolve 之后才把 pendingPrompt 置 null，同步嵌套会被它覆盖。
          requestPrompt({
            title: '更改文件夹密码',
            label: '输入当前密码',
            initialValue: '',
            confirmLabel: '下一步',
            onSubmit: async (oldPw) => {
              if (!oldPw) return
              const ok = await window.api.photos.verifyFolderPassword(fid, oldPw).catch(() => false)
              if (!ok) {
                useToast().error('当前密码不正确')
                return
              }
              setTimeout(() => {
                requestPrompt({
                  title: '更改文件夹密码',
                  label: '输入新密码',
                  initialValue: '',
                  confirmLabel: '保存',
                  onSubmit: async (pw) => {
                    if (!pw) return
                    await window.api.photos.setFolderPassword(fid, pw, oldPw)
                    await data.loadFolders()
                    useToast().success('文件夹密码已更新')
                  }
                })
              }, 0)
            }
          })
          return
        }
        if (key === 'sub:password:pw-remove') {
          requestPrompt({
            title: '移除文件夹密码',
            label: '输入原密码',
            initialValue: '',
            confirmLabel: '移除',
            onSubmit: async (pw) => {
              const ok = await window.api.photos.removeFolderPassword(fid, pw)
              if (ok) {
                await data.loadFolders()
                useToast().success('已移除文件夹密码')
              } else {
                useToast().error('密码错误，移除失败')
              }
            }
          })
          return
        }
        if (key.startsWith('sub:sort:')) {
          const mode = key.slice('sub:sort:'.length)
          if (mode === 'name' || mode === 'created' || mode === 'modified' || mode === 'custom') {
            setFolderSort(mode)
          }
          return
        }
        if (key === 'clone') {
          void cloneFolder(fid)
          return
        }
        if (key === 'sub:export:do') {
          void window.api.photos
            .exportFolder(fid)
            .then((n) => useToast().success(`已导出 ${n} 个文件`, { description: '见所选目录' }))
            .catch((err: Error) => useToast().error('导出失败', { description: err.message }))
          return
        }
        if (key.startsWith('sub:add-lib:')) {
          const libId = key.slice('sub:add-lib:'.length)
          const target = libraryList.value.find((l) => l.id === libId)
          if (!target) return
          void window.api.photos
            .getFolderPhotos(fid)
            .then((photos) =>
              window.api.libraries.moveTo(
                libId,
                photos.map((p) => p.id)
              )
            )
            .then((result) => {
              void data.loadFolders()
              useToast().success('已添加至其它资源库', {
                description: `「${target.name}」新增 ${result.moved} 项；重复跳过 ${result.skipped} 项`
              })
            })
            .catch((err: Error) => useToast().error('添加失败', { description: err.message }))
          return
        }
        if (key.startsWith('sub:folder-icon:')) {
          const emoji = key.slice('sub:folder-icon:'.length)
          void window.api.photos
            .setFolderIcon(fid, emoji === '__none' ? null : emoji)
            .then(() => data.loadFolders())
            .catch((err: Error) => useToast().error('设置失败', { description: err.message }))
          return
        }
        if (key === 'new') {
          // 二十四轮（Eagle ⌘⇧N）：无弹窗，根目录立即创建 + 行内命名
          void actions.createFolderInline()
          return
        }
        if (key === 'new-sub') {
          // 二十四轮（Eagle ⌥N）：无弹窗，在该文件夹下立即创建 + 行内命名
          void actions.createFolderInline(fid)
          return
        }
        if (key === 'expand-this') {
          toggleExpand(fid)
          return
        }
        if (key === 'expand-siblings') {
          toggleSiblingExpand(fid)
          return
        }
        if (key === 'expand-all') {
          toggleAllExpand()
          return
        }
        if (key === 'show-sub') {
          toggleShowSubContent(fid)
          return
        }
        // R4：锁定文件夹的重命名/删除需先通过密码验证（title 可能带 🔒 标记，用真实名称）；
        // 未锁定的重命名走侧栏行内编辑（Eagle ⌘R 行为）
        if (folder?.hasPassword && !unlockedFolderIds.value.has(fid)) {
          requestPrompt({
            title: `「${folder.name}」已加密`,
            label: '输入文件夹密码',
            initialValue: '',
            confirmLabel: '解锁',
            onSubmit: async (pw) => {
              const ok = await window.api.photos.verifyFolderPassword(fid, pw)
              if (!ok) {
                useToast().error('密码错误')
                return
              }
              unlockedFolderIds.value.add(fid)
              if (key === 'rename') actions.startFolderInlineRename(fid)
              else if (key === 'delete') actions.deleteFolderById(fid, folder.name)
            }
          })
          return
        }
        if (key === 'rename') actions.startFolderInlineRename(fid)
        else if (key === 'delete') actions.deleteFolderById(fid, folder?.name ?? item.title)
      },
      { searchable: true }
    )
  }

  /** 二十四轮：快速访问行右键菜单 */
  function openQuickMenu(item: TreeItem, e: MouseEvent): void {
    const fid = item.key.slice(6)
    menu.open(
      e.clientX,
      e.clientY,
      [
        { key: 'open', label: '打开', icon: 'ic-arrow-right' },
        { key: 'd1', divider: true },
        {
          key: 'remove',
          label: '从"快速访问"移除',
          icon: 'context-menu/ic-favorite-remove'
        }
      ],
      (key) => {
        if (key === 'open') openItem(item)
        else if (key === 'remove') {
          toggleQuickAccess(fid)
          useToast().success('已从快速访问移除')
        }
      }
    )
  }

  /** M4：targetId 是否为 albumId 的祖先（「移动到…」子菜单排除自身后代，防环——
   *  与文件夹菜单的 isDescendantFolder 同构，环防护主进程再兜一道） */
  function isDescendantAlbum(targetId: string, albumId: string): boolean {
    let pid: string | null | undefined = albumId
    const seen = new Set<string>()
    while (pid && !seen.has(pid)) {
      if (pid === targetId) return true
      seen.add(pid)
      pid = data.smartAlbums.value.find((a) => a.id === pid)?.parentId ?? null
    }
    return false
  }

  /** M4：移动智能夹（改父级；null = 根级） */
  function moveSmartAlbum(id: string, target: string | null): void {
    void window.api.photos
      .moveSmartAlbum(id, target)
      .then(() => {
        void data.loadSmartAlbums()
        useToast().success(target ? '智能夹已移动' : '已移动到根目录')
      })
      .catch((err: Error) => useToast().error('移动失败', { description: err.message }))
  }

  function openSmartMenu(item: TreeItem, e: MouseEvent): void {
    const albumId = item.key.slice(6)
    const album = data.smartAlbums.value.find((a) => a.id === albumId)
    const moveTargets: MenuItem[] = [
      {
        key: 'to-root',
        label: '移动到根目录',
        icon: 'context-menu/ic-folder-move',
        disabled: (album?.parentId ?? null) === null
      },
      ...data.smartAlbums.value
        .filter((a) => a.id !== albumId && !isDescendantAlbum(albumId, a.id))
        .map((a) => ({
          key: a.id,
          label: a.name,
          icon: 'context-menu/ic-search-scope-folder',
          disabled: (album?.parentId ?? null) === a.id
        }))
    ]
    menu.open(
      e.clientX,
      e.clientY,
      [
        { key: 'open', label: '打开', icon: 'ic-arrow-right' },
        { key: 'd1', divider: true },
        {
          key: 'move',
          label: '移动到…',
          icon: 'context-menu/ic-folder-move',
          children: moveTargets
        },
        { key: 'edit', label: '编辑规则', icon: 'context-menu/ic-rename' },
        {
          key: 'delete',
          label: '删除收藏夹',
          icon: 'context-menu/ic-file-move-trash',
          danger: true
        }
      ],
      (key) => {
        if (key.startsWith('sub:smart-move:')) {
          const child = key.slice('sub:smart-move:'.length)
          moveSmartAlbum(albumId, child === 'to-root' ? null : child)
          return
        }
        if (key === 'open') openItem(item)
        else if (key === 'edit') {
          if (album) actions.openSmartAlbumModal(album)
        } else if (key === 'delete') {
          if (album) actions.deleteSmartAlbumById(album)
        }
      }
    )
  }

  /** 打开标签管理页（D-013 页化；Eagle 固定项「标签管理」） */

  function openLibraryMenu(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const others = libraryList.value.filter((l) => !l.active)
    menu.open(
      rect.left,
      rect.bottom + 4,
      [
        ...libraryList.value.map((l) => ({
          key: `lib-${l.id}`,
          label: l.active ? `✓ ${l.name}` : l.name,
          icon: l.active ? 'ic-check' : 'ic-library-opened'
        })),
        { key: 'd1', divider: true },
        { key: 'create', label: '新建资源库…', icon: 'ic-library-panel-create' },
        { key: 'rename', label: '重命名当前资源库…', icon: 'ic-manage-device-edit' },
        { key: 'health', label: '库体检与存储分析…', icon: 'ic_cog' },
        { key: 'history', label: '操作历史…', icon: 'ic_clock' },
        {
          key: 'merge',
          label: '合并其它资源库…',
          icon: 'ic-library-panel-merge',
          disabled: others.length === 0
        },
        {
          key: 'remove',
          label: '移除资源库登记…',
          icon: 'ic-manage-device-remove',
          disabled: libraryList.value.length < 2
        }
      ],
      async (key) => {
        if (key.startsWith('lib-')) {
          const id = key.slice(4)
          const target = libraryList.value.find((l) => l.id === id)
          if (!target || target.active) return
          requestConfirm(
            '切换资源库',
            `切换到「${target.name}」将重新加载应用（通常 1–3 秒）。`,
            '切换',
            async () => {
              await switchToLibrary(id, target.name)
            }
          )
        } else if (key === 'create') {
          requestPrompt({
            title: '新建资源库',
            label: '资源库名称',
            initialValue: '',
            confirmLabel: '创建',
            onSubmit: async (name) => {
              const created = await window.api.libraries.create(name)
              requestConfirm(
                '切换到新资源库？',
                `「${created.name}」已创建，切换将重新加载应用。`,
                '切换',
                async () => {
                  await switchToLibrary(created.id, created.name)
                }
              )
            }
          })
        } else if (key === 'rename') {
          requestPrompt({
            title: '重命名资源库',
            label: '新名称',
            initialValue: activeLibraryName.value,
            confirmLabel: '重命名',
            onSubmit: async (name) => {
              const res = await window.api.libraries.list()
              if (res.activeId) await window.api.libraries.rename(res.activeId, name)
              await reloadLibraries()
            }
          })
        } else if (key === 'health') {
          healthOpen.value = true
        } else if (key === 'history') {
          historyOpen.value = true
        } else if (key === 'merge') {
          requestPrompt({
            title: '合并其它资源库',
            label: '来源资源库名称',
            initialValue: '',
            confirmLabel: '预览',
            onSubmit: async (name) => {
              const source = libraryList.value.find((l) => !l.active && l.name === name.trim())
              if (!source) {
                useToast().error('未找到该资源库', { description: name })
                return
              }
              try {
                const preview = await window.api.libraries.mergePreview(source.id)
                requestConfirm(
                  `合并「${source.name}」？`,
                  `共 ${preview.photosTotal} 项素材：将新增 ${preview.photosToAdd} 项、跳过重复 ${preview.photosSkipped} 项；` +
                    `标签新增 ${preview.tagsToAdd} 个。合并会拷贝源库文件字节，可随时取消。`,
                  '开始合并',
                  async () => {
                    mergeProgress.value = {
                      phase: 'tags',
                      current: 0,
                      total: 0,
                      photosAdded: 0,
                      photosSkipped: 0,
                      tagsAdded: 0
                    }
                    try {
                      const result = await window.api.libraries.mergeFrom(source.id)
                      mergeProgress.value = null
                      if (result.error) {
                        useToast().warning('合并中断', {
                          description: `已新增 ${result.photosAdded} 项；${result.error}`
                        })
                      } else if (result.cancelled) {
                        useToast().info('已取消合并', {
                          description: `已保留新增的 ${result.photosAdded} 项素材、${result.tagsAdded} 个标签`
                        })
                      } else {
                        useToast().success('合并完成', {
                          description: `新增 ${result.photosAdded} 项素材、${result.tagsAdded} 个标签；跳过重复 ${result.photosSkipped} 项`
                        })
                      }
                      await reloadLibraries()
                    } catch (error) {
                      mergeProgress.value = null
                      throw error
                    }
                  }
                )
              } catch (error) {
                useToast().error('预览失败', { description: (error as Error).message })
              }
            }
          })
        } else if (key === 'remove') {
          requestPrompt({
            title: '移除资源库登记',
            label: '要移除的资源库名称（不删除磁盘文件）',
            initialValue: '',
            confirmLabel: '移除登记',
            onSubmit: async (name) => {
              const source = libraryList.value.find((l) => l.name === name.trim())
              if (!source) {
                useToast().error('未找到该资源库', { description: name })
                return
              }
              const ok = await window.api.libraries.unregister(source.id)
              if (ok) useToast().success('已移除登记')
              else useToast().error('移除失败', { description: '默认资源库不可移除' })
              await reloadLibraries()
            }
          })
        }
      }
    )
  }

  function openTrashMenu(e: MouseEvent): void {
    menu.open(
      e.clientX,
      e.clientY,
      [
        { key: 'open', label: '打开回收站', icon: 'context-menu/ic-file-move-trash' },
        { key: 'd1', divider: true },
        {
          key: 'clear',
          label: '清空回收站',
          icon: 'context-menu/ic-trash-empty',
          danger: true,
          disabled: data.recycleCount.value === 0
        }
      ],
      (key) => {
        if (key === 'open')
          openItem({ key: 'trash', view: 'trash', title: '回收站', icon: 'ic_trashbin' })
        else if (key === 'clear') actions.handleClearRecycleBin()
      }
    )
  }

  // ── 拖拽落点（文件夹）──

  return {
    openFolderMenu,
    openQuickMenu,
    isDescendantAlbum,
    moveSmartAlbum,
    openSmartMenu,
    openLibraryMenu,
    openTrashMenu
  }
}
