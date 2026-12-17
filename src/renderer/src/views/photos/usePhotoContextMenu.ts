/**
 * photos/index.vue · 空白区/素材卡片右键菜单构建与菜单动作分发。
 * 从 photos/index.vue 拆出，通过 ctx 注入页面状态与动作，行为保持不变。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Photo } from '../../types/photo'
import { useToast } from '../../composables/useToast'
import { buildItemLink } from '@shared/deepLink'
import type { MenuItem } from '@composables/useContextMenu'
import type { WallpaperMode } from '@shared/wallpaper'
import { buildRecentItems, splitMoreItems } from './constants/contextMenuSections'
import { bookmarkTitleOf, selectionCapabilitiesOf } from '@shared/assetVisuals'
import { REVERSE_SEARCH_ENGINES } from '../../../../main/utils/reverseSearch'
import { MODE_LABEL } from './composables/useWallpaper'
import { openBlankContextMenuImpl } from './photoContextMenuBlank'
import { fmtDuration } from './components/photoInspectorHelpers'
import { getInstalledFontFamilies, isFamilyInstalled } from '../../utils/installedFonts'

export interface PhotoContextMenuApi {
  openBlankContextMenu: (e: MouseEvent) => void
  openPhotoContextMenu: (payload: { photo: Photo; x: number; y: number }) => void
  handleMenuAction: (rawKey: string, ids: string[], photo: Photo) => Promise<void>
}

export function usePhotoContextMenu(ctx: Record<string, any>): PhotoContextMenuApi {
  const {
    batchRenameOpen,
    MORE_MENU_KEYS,
    actions,
    aiBatch,
    aiEntryVisible,
    beginInlineRename,
    briefMode,
    byIds,
    clearSelection,
    clipboard,
    convertIds,
    data,
    fileManagers,
    filters,
    inspectorExpanded,
    loadAll,
    loadRecentMenuKeys,
    menu,
    onPreviewPhoto,
    rememberMenuKey,
    replaceSelection,
    requestPrompt,
    scan,
    selectedIds,
    tabs,
    toggleGrayscale,
    visionReady,
    wallpaper
  } = ctx
  function openBlankContextMenu(e: MouseEvent): void {
    openBlankContextMenuImpl(ctx, e)
  }

  /** 分页化阶段 2：当前视图对应的分页目标（回收站/搜索/收藏/文件夹/主视图） */

  function openPhotoContextMenu({ photo, x, y }: { photo: Photo; x: number; y: number }): void {
    if (filters.isMapView.value) return
    const inTrash = filters.isTrashView.value
    // R1（Eagle 行为）：右键未选中的卡片会先选中它（检查器同步刷新）；
    // 右键已选中的卡片保持现有多选
    if (!selectedIds.value.includes(photo.id)) {
      replaceSelection([photo.id])
    }
    // 右键未选中的卡片：以该卡为唯一操作对象；选中的多卡：批量语义
    const ids = selectedIds.value.includes(photo.id) ? [...selectedIds.value] : [photo.id]

    if (inTrash) {
      // 批量恢复语义写进行标签（5 千条回收站里右键多选时看得清作用范围）；
      // 文件已丢失的素材「在访达中打开」必然失败 → 有断链标记即禁用；
      // 清空回收站复用侧栏同款确认弹窗（彻底删除必须有确认）
      const trashed = byIds(ids)
      menu.open(
        x,
        y,
        [
          {
            key: 'restore',
            label: ids.length > 1 ? `恢复（${ids.length} 条）` : '恢复',
            icon: 'ic_refresh'
          },
          { key: 'd1', divider: true },
          {
            key: 'reveal',
            label: '在访达中打开',
            icon: 'context-menu/ic-open-finder',
            disabled: trashed.some((p) => p.missingAt != null)
          },
          { key: 'd2', divider: true },
          {
            key: 'clear',
            label: '清空回收站…',
            icon: 'context-menu/ic-trash-empty',
            danger: true
          }
        ],
        (key) => {
          if (key === 'restore') actions.handleRestoreIds(ids)
          else if (key === 'reveal') actions.revealInFolder(byIds(ids))
          else if (key === 'clear') actions.handleClearRecycleBin()
        }
      )
      return
    }

    // 十五轮：菜单结构对齐 Eagle 4.0 卡片右键实拍（在新窗口打开/默认应用/访达｜插件｜
    // 上次文件夹/文件夹/其它资源库/导出｜分享｜重命名/复制…｜创建副本/以图搜图/黑白预览｜…更多平铺｜回收站）；
    // 十八轮 P3 全部补齐：在其它应用打开…、缩略图背景（平铺 4 项）、简报模式 F5、
    // 打开文件所在的位置（第三方文件管理器动态列出）、复制…（来源 URL/注释）；
    // …更多▸（置顶/封面/壁纸/收藏/评分/移出）收敛为平铺区（UContextMenu 无层级）；
    const isSingle = ids.length === 1
    // 按具体素材类型裁剪菜单：文本/代码/文档/音频/字体/书签与图片/视频各自只看到
    // 真实适用的专属动作；多选混合类型时按「全部满足」取交集（保守口径）。
    const selectedPhotos = byIds(ids)
    const caps = selectionCapabilitiesOf(selectedPhotos)
    const allImages = caps.allImages
    // 类型专属动作：仅单选时展示，避免多选混合类型出现语义错误的一次性动作
    const typeSpecificItems: MenuItem[] = []
    if (caps.singleAudio) {
      typeSpecificItems.push(
        { key: 'play-audio', label: '播放音频', icon: 'player/ic-toolbar-play' },
        {
          key: 'copy-audio-duration',
          label: '复制时长',
          icon: 'context-menu/ic-filter-item-duration',
          disabled: !photo.durationMs
        }
      )
    }
    if (caps.singleFont) {
      typeSpecificItems.push(
        { key: 'install-font', label: '安装字体', icon: 'ic_download' },
        { key: 'copy-font-info', label: '复制字体信息', icon: 'context-menu/ic-filter-item-note' }
      )
    }
    if (caps.singleBookmark) {
      if (photo.sourceUrl) {
        typeSpecificItems.push({ key: 'open-bookmark', label: '打开来源链接', icon: 'ic_earth' })
      }
      typeSpecificItems.push({
        key: 'copy-bookmark-title',
        label: '复制书签标题',
        icon: 'context-menu/ic-filter-item-note'
      })
    }
    if (caps.singleOfficeDoc) {
      if (photo.docText) {
        typeSpecificItems.push({
          key: 'copy-doc-text',
          label: '复制文档正文',
          icon: 'context-menu/ic-filter-item-note'
        })
      }
      typeSpecificItems.push({
        key: 'extract-doc-text',
        label: photo.docText ? '重新提取文档正文' : '提取文档正文',
        icon: 'ic_refresh'
      })
    }
    const lastFolderId = (() => {
      try {
        return localStorage.getItem('leaf.last-used-folder')
      } catch {
        return null
      }
    })()
    const items: MenuItem[] = [
      { key: 'open', label: '打开预览', icon: 'context-menu/ic-open-eagle' },
      { key: 'new-window', label: '在新窗口打开', icon: 'context-menu/ic-open-new-window' },
      {
        key: 'open-default',
        label: '在默认应用打开',
        icon: 'context-menu/ic-open-default',
        disabled: !isSingle
      },
      // 十八轮 P3：在其它应用打开（Eagle 在其它应用打开▸；弹出应用选择器）
      {
        key: 'open-with',
        label: '在其它应用打开…',
        icon: 'context-menu/ic-open-other',
        disabled: !isSingle
      },
      { key: 'reveal', label: '在访达中打开', icon: 'context-menu/ic-open-finder' },
      // 十八轮 P3：打开文件所在的位置▸——动态列出已安装的第三方文件管理器
      ...fileManagers.value.map((fm) => ({
        key: `reveal-app:${fm.name}`,
        label: `在${fm.name}中打开`,
        icon: 'context-menu/ic-open-finder',
        disabled: !isSingle
      })),
      { key: 'd1', divider: true },
      { key: 'plugins', label: '插件…', icon: 'ic-toolbar-plugin' },
      { key: 'd2', divider: true },
      {
        key: 'add-last-folder',
        label: '添加至上次使用的文件夹…',
        icon: 'context-menu/ic-folder-add-to',
        disabled: !lastFolderId
      },
      { key: 'add-folder', label: '添加至文件夹…', icon: 'context-menu/ic-folder-add-to' },
      {
        key: 'new-folder-with',
        label: ids.length > 1 ? `用所选项目新建文件夹（${ids.length} 项）` : '用所选项目新建文件夹',
        icon: 'context-menu/ic-folder-new-with-selection'
      },
      { key: 'move-lib', label: '添加至其它资源库…', icon: 'context-menu/ic-library-add-to' },
      { key: 'export', label: '导出…', icon: 'context-menu/ic-export' },
      { key: 'export-csv', label: '导出 CSV…', icon: 'context-menu/ic-export-csv' },
      ...(ids.length >= 2
        ? [
            {
              key: 'collage',
              label: `创建拼图（${ids.length} 张）`,
              icon: 'context-menu/ic-file-combine',
              disabled: !caps.allBitmapImages
            } as MenuItem
          ]
        : []),
      // F3（Eagle 格式转换器）：转换为子菜单（仅位图图片——PDF/AI/PSD 等不做转码）
      ...(caps.allBitmapImages
        ? [
            {
              key: 'convert',
              label: '转换为…',
              icon: 'context-menu/ic-export',
              children: [
                { key: 'webp', label: 'WebP（质量 82）' },
                { key: 'png', label: 'PNG' },
                { key: 'jpg', label: 'JPG' },
                { key: 'avif', label: 'AVIF' },
                { key: 'custom', label: '质量 / 尺寸自定…' }
              ]
            } as MenuItem
          ]
        : []),
      { key: 'd3', divider: true },
      { key: 'share', label: '分享', icon: 'ic_earth' },
      { key: 'd4', divider: true },
      ...(ids.length > 1
        ? [
            {
              key: 'batch-rename',
              label: `批量重命名（${ids.length} 项）…`,
              icon: 'context-menu/ic-rename'
            } as MenuItem
          ]
        : []),
      ...(aiEntryVisible(ids)
        ? [
            {
              key: 'ai-batch-meta',
              label: `AI 摘要与标签（${ids.length} 项）…`,
              icon: 'context-menu/ic-ai'
            } as MenuItem
          ]
        : []),
      ...(isSingle
        ? [{ key: 'rename', label: '重命名 ⌘R', icon: 'context-menu/ic-rename' } as MenuItem]
        : []),
      // F1（Eagle）：剪切 → 目标文件夹 ⌘V 粘贴移动
      { key: 'cut', label: '剪切 ⌘X', icon: 'context-menu/ic-file-copy' },
      // 复制…▸（Eagle 4 子菜单形态；原 10 项平铺收敛）
      {
        key: 'copy-more',
        label: '复制…',
        icon: 'context-menu/ic-file-copy',
        children: [
          { key: 'copy', label: '复制文件 ⌘C' },
          { key: 'copy-path', label: '复制文件路径 ⌥⌘C' },
          { key: 'copy-link', label: '复制素材链接' },
          { key: 'copy-title', label: '复制标题', disabled: !isSingle },
          {
            key: 'copy-tags',
            label: '复制标签',
            disabled: !isSingle || photo.tags.length === 0
          },
          { key: 'copy-url', label: '复制来源 URL', disabled: !isSingle || !photo.sourceUrl },
          { key: 'copy-desc', label: '复制注释', disabled: !isSingle || !photo.description },
          { key: 'copy-folder-path', label: '复制文件夹路径', disabled: !isSingle },
          ...(caps.allThumbable
            ? [{ key: 'copy-thumb', label: '复制缩略图', disabled: !isSingle }]
            : []),
          ...(allImages ? [{ key: 'copy-base64', label: '复制 Base64', disabled: !isSingle }] : [])
        ]
      },
      { key: 'paste-tags', label: '粘贴标签 ⌘V', icon: 'context-menu/ic-tag-paste' },
      { key: 'd5', divider: true },
      {
        key: 'duplicate',
        label: '创建副本 ⌘D',
        icon: 'context-menu/ic-clone',
        disabled: !isSingle
      },
      { key: 'replace-file', label: '替换文件…', icon: 'ic_refresh', disabled: !isSingle },
      // F11：断链素材重新定位
      ...(photo.missingAt
        ? [
            {
              key: 'relink-file',
              label: '重新定位文件…',
              icon: 'ic_refresh',
              disabled: !isSingle
            } as MenuItem
          ]
        : []),
      ...(typeSpecificItems.length
        ? [{ key: 'd-type', divider: true } as MenuItem, ...typeSpecificItems]
        : []),
      // 视频/GIF：重新抓取封面帧（Eagle 设当前画面为封面/刷新缩略图的落地版）
      ...(caps.allVideoOrGif
        ? [
            {
              key: 'reextract-cover',
              label: '重新抓取封面',
              icon: 'context-menu/ic-video-update-thumbnail',
              disabled: !isSingle
            },
            {
              key: 'copy-frame',
              label: '拷贝当前画面',
              icon: 'context-menu/ic-file-copy',
              disabled: !isSingle
            },
            {
              key: 'save-frame',
              label: '保存当前画面',
              icon: 'context-menu/ic-export',
              disabled: !isSingle
            } as MenuItem
          ]
        : []),
      ...(caps.allRefreshable
        ? [
            {
              key: 'refresh-thumb',
              label: '刷新缩略图',
              icon: 'context-menu/ic-video-update-thumbnail'
            } as MenuItem
          ]
        : []),
      // 颜色分析适用于图片/视频；以下四项为位图图片专属（PDF/AI/PSD 也不展示）
      ...(caps.allRefreshable
        ? [
            {
              key: 'reanalyze-color',
              label: '重新分析颜色',
              icon: 'context-menu/ic-filter-item-color'
            } as MenuItem
          ]
        : []),
      ...(caps.allBitmapImages
        ? [
            { key: 'similar', label: '以图搜图', icon: 'context-menu/ic-search-by-image' },
            // 反向图搜▸（Eagle find > reverse）：引擎只认 URL/上传，本地位图先进剪贴板再开页粘贴；
            // 多选禁用（一次只贴一张）
            {
              key: 'reverse-search',
              label: '反向图搜',
              icon: 'context-menu/ic-reverse-search',
              disabled: ids.length > 1,
              children: REVERSE_SEARCH_ENGINES.map((e) => ({ key: e.id, label: e.name }))
            },
            { key: 'gray-preview', label: '黑白预览', icon: 'context-menu/ic-grayscale' }
          ]
        : []),
      // 缩略图背景▸（Eagle 子菜单形态；棋盘底只作用于位图缩略图）
      ...(allImages
        ? [
            { key: 'd-thumbbg', divider: true },
            {
              key: 'thumbbg',
              label: '缩略图背景…',
              icon: 'context-menu/ic-file-transparent-grid',
              children: [
                {
                  key: 'auto',
                  label: '自动',
                  checked: tabs.active.display.thumbBackground === 'auto'
                },
                {
                  key: 'white',
                  label: '白色',
                  checked: tabs.active.display.thumbBackground === 'white'
                },
                {
                  key: 'dark',
                  label: '深色棋盘',
                  checked: tabs.active.display.thumbBackground === 'dark'
                },
                {
                  key: 'transparent',
                  label: '透明',
                  checked: tabs.active.display.thumbBackground === 'transparent'
                }
              ]
            }
          ]
        : []),
      { key: 'd6', divider: true },
      { key: 'pin', label: photo.pinnedAt ? '取消置顶' : '置顶', icon: 'ic-toolbar-pin' },
      ...(filters.activeFolder.value && caps.allThumbable
        ? [
            {
              key: 'set-cover',
              label: '设为文件夹封面',
              icon: 'context-menu/ic-folder-set-cover',
              disabled: !isSingle
            } as MenuItem
          ]
        : []),
      ...(caps.allBitmapImages
        ? [
            {
              key: 'set-wallpaper',
              label: '设为壁纸',
              icon: 'ic_texture',
              disabled: ids.length > 1,
              // 父项与首子项都是自动适配（父项在子菜单展开时不易点，故子菜单里也给出）
              children: (['auto', 'cover', 'blurred', 'original'] as WallpaperMode[]).map(
                (key) => ({
                  key,
                  label: key === 'auto' ? `${MODE_LABEL.auto}（按屏判定）` : MODE_LABEL[key]
                })
              )
            } as MenuItem
          ]
        : []),
      {
        key: 'favorite',
        label: photo.isFavorite ? '取消收藏' : '收藏',
        icon: photo.isFavorite ? 'context-menu/ic-favorite-remove' : 'ic_star'
      },
      // Eagle 形态：评分 = 单行 5 颗星（点第 N 颗设 N 星），不再是 5 行堆叠的 ★ 文本行
      {
        key: 'rate-row',
        label: '评分',
        stars: byIds(ids).every((p) => p.rating === byIds(ids)[0].rating) ? byIds(ids)[0].rating : 0
      },
      { key: 'rate-0', label: '清除评分', disabled: byIds(ids).every((p) => p.rating === 0) }
    ]
    // 文件夹上下文：移出操作
    if (filters.activeFolder.value) {
      items.push({
        key: 'remove-from-folder',
        label: `移出「${filters.activeFolder.value.name}」`,
        icon: 'ic-modal-close'
      })
    }
    items.push({ key: 'd7', divider: true })
    items.push({
      key: 'delete',
      label: '丢到回收站 ⌘⌫',
      icon: 'context-menu/ic-file-move-trash',
      danger: true
    })

    // G-03：最近使用置顶，低频项收进「更多」；搜索框仍覆盖主菜单全部可见项
    const { main, more } = splitMoreItems(items, MORE_MENU_KEYS)
    const recent = buildRecentItems(items, loadRecentMenuKeys()).slice(0, 3)
    const finalItems: MenuItem[] = recent.length
      ? [...recent, { key: 'd-recent', divider: true }, ...main]
      : main
    if (more.length > 0) {
      finalItems.push({
        key: 'more',
        label: `更多操作（${more.length}）`,
        children: more
      })
    }

    menu.open(
      x,
      y,
      finalItems,
      (rawKey) => {
        rememberMenuKey(rawKey)
        // 统一错误兜底（审查 P3-36）：菜单动作里的裸 await 任一 reject
        // 曾成为无提示的 unhandled rejection
        void (async () => {
          try {
            await handleMenuAction(rawKey, ids, photo)
          } catch (err) {
            useToast().error('操作失败', { description: (err as Error).message })
          }
        })()
      },
      { searchable: true }
    )
  }

  /** 右键菜单动作派发（供带兜底的 wrapper 调用） */

  async function handleMenuAction(rawKey: string, ids: string[], photo: Photo): Promise<void> {
    {
      // 子菜单派发：UContextMenu 以 sub:<parent>:<child> 回传，归一成既有 key
      let key = rawKey
      if (key.startsWith('sub:more:')) key = key.slice('sub:more:'.length)
      if (key.startsWith('sub:copy-more:')) key = key.slice('sub:copy-more:'.length)
      if (key.startsWith('sub:thumbbg:')) key = `thumbbg-${key.slice('sub:thumbbg:'.length)}`
      if (key.startsWith('sub:set-wallpaper:'))
        key = `wallpaper-${key.slice('sub:set-wallpaper:'.length)}`
      if (key === 'new-window') {
        // 十五轮 D18：新窗口打开当前视图（boot-view 参数驱动；引导窗口不回写持久化）
        void window.api.createNewWindow(`/photos?boot-view=${encodeURIComponent(tabs.activeView)}`)
      } else if (key === 'plugins') {
        // 十五轮 D20：打开插件管理面板（TitleBar 挂载，事件转发）
        window.dispatchEvent(new CustomEvent('leaf:open-plugins'))
      } else if (key === 'add-last-folder') {
        const fid = localStorage.getItem('leaf.last-used-folder')
        if (fid) {
          actions.addToFolder(fid, ids)
          useToast().success(`已添加 ${ids.length} 项至文件夹`)
        }
      } else if (key === 'share') {
        // 阶段 5：原生分享面板（NSSharingServicePicker addon）；不可用回退复制降级
        const paths = byIds(ids).map((p) => p.filePath)
        const opened = await window.api.system.shareFiles(paths)
        if (opened) {
          useToast().success('分享面板已打开')
        } else {
          const ok = await window.api.photos.copyToClipboard(paths)
          if (ok)
            useToast().success('已复制文件', { description: '可在 Finder / 聊天应用粘贴分享' })
          else useToast().error('分享失败', { description: '文件不存在或已被移动' })
        }
      } else if (key === 'open') {
        onPreviewPhoto(photo)
      } else if (key === 'play-audio') {
        onPreviewPhoto(photo, { autoplayAudio: true })
      } else if (key === 'copy-audio-duration') {
        if (!photo.durationMs) {
          useToast().warning('暂无时长信息', { description: '该音频未解析出可复制的时长' })
        } else {
          const text = fmtDuration(photo.durationMs)
          await window.api.photos.copyText(text)
          useToast().success('已复制时长', { description: text })
        }
      } else if (key === 'install-font') {
        const ok = await window.api.system.openPath(photo.filePath)
        if (!ok) useToast().error('打开字体文件失败', { description: '文件不存在或已被移动' })
      } else if (key === 'copy-font-info') {
        let info: Awaited<ReturnType<typeof window.api.photos.fontInfo>> | null = null
        try {
          info = await window.api.photos.fontInfo(photo.filePath)
        } catch {
          info = null
        }
        if (!info?.familyName) {
          useToast().error('读取字体信息失败', { description: '无法解析该字体文件' })
        } else {
          const families = await getInstalledFontFamilies()
          const installed = isFamilyInstalled(families, info.familyName)
          const lines = [
            `字体族：${info.familyName}`,
            info.subfamilyName ? `样式：${info.subfamilyName}` : '',
            info.fullName && info.fullName !== info.familyName ? `全名：${info.fullName}` : '',
            `安装状态：${installed ? '已安装' : '未安装'}`
          ].filter(Boolean)
          const text = lines.join('\n')
          await window.api.photos.copyText(text)
          useToast().success('已复制字体信息', { description: info.familyName })
        }
      } else if (key === 'open-bookmark') {
        if (photo.sourceUrl) {
          const ok = await window.api.system.openExternal(photo.sourceUrl)
          if (!ok) useToast().error('打开链接失败', { description: photo.sourceUrl })
        }
      } else if (key === 'copy-bookmark-title') {
        const title = bookmarkTitleOf(photo.fileName)
        await window.api.photos.copyText(title)
        useToast().success('已复制书签标题', { description: title })
      } else if (key === 'copy-doc-text') {
        if (photo.docText) {
          await window.api.photos.copyText(photo.docText)
          useToast().success('已复制文档正文', {
            description: `${photo.docText.length} 字`
          })
        }
      } else if (key === 'extract-doc-text') {
        const r = await window.api.photos.retryAnalysis(photo.id, 'doc')
        if (r.ok) {
          await loadAll()
          useToast().success(photo.docText ? '已重新提交正文提取' : '已提交正文提取', {
            description: '提取完成后会自动更新文档正文'
          })
        } else if (r.error?.includes('未开启')) {
          // 内容识别默认关闭：直接给可点击的开启入口，避免用户去设置页翻开关后回来重试
          useToast().error('文档正文抽取未开启', {
            description: '开启「内容识别」后即可提取并复制文档正文',
            duration: 8000,
            action: {
              label: '启用并重试',
              onClick: () => {
                void (async () => {
                  try {
                    await window.api.photos.setDocTextEnabled(true)
                    const retry = await window.api.photos.retryAnalysis(photo.id, 'doc')
                    if (retry.ok) {
                      await loadAll()
                      useToast().success(
                        photo.docText ? '已重新提交正文提取' : '已开启并提交正文提取',
                        { description: '提取完成后会自动更新文档正文' }
                      )
                    } else {
                      useToast().error('提取文档正文失败', { description: retry.error })
                    }
                  } catch (error) {
                    useToast().error('提取文档正文失败', {
                      description: (error as Error).message
                    })
                  }
                })()
              }
            }
          })
        } else {
          useToast().error('提取文档正文失败', { description: r.error })
        }
      } else if (key === 'favorite') {
        for (const id of ids) void actions.handleToggleFavorite(id)
      } else if (key.startsWith('rate-')) {
        const rating = Number(key.slice(5))
        for (const id of ids) void actions.handleSetRating(id, rating)
      } else if (key === 'rename') {
        beginInlineRename(photo)
      } else if (key === 'open-default') {
        const ok = await window.api.photos.openWithDefault(photo.filePath)
        if (!ok) useToast().error('打开失败', { description: '文件不存在或已被移动' })
      } else if (key === 'open-with') {
        // 十八轮 P3：在其它应用打开——弹出应用选择器，选定后用该应用打开文件
        const appPath = await window.api.system.pickApp()
        if (appPath) {
          const ok = await window.api.system.openWith(photo.filePath, appPath)
          if (!ok) useToast().error('打开失败', { description: '无法用所选应用打开文件' })
        }
      } else if (key === 'pin') {
        const target = !photo.pinnedAt
        for (const id of ids) {
          const updated = await window.api.photos.setPinned(id, target)
          if (updated) data.replacePhotoLocal(updated)
        }
      } else if (key === 'set-cover') {
        if (filters.activeFolder.value) {
          await window.api.photos.setFolderCover(filters.activeFolder.value.id, photo.id)
          await data.loadFolders()
          useToast().success('已设为文件夹封面', { description: photo.fileName })
        }
      } else if (key === 'copy-path') {
        await window.api.photos.copyText(
          byIds(ids)
            .map((p) => p.filePath)
            .join('\n')
        )
        useToast().success('已复制文件路径')
      } else if (key === 'copy-link') {
        // 深链 leaf://item/<id>（Eagle「复制 Eagle 链接」口径；检查器同款，形状在 @shared/deepLink）
        await window.api.photos.copyText(
          byIds(ids)
            .map((p) => buildItemLink(p.id))
            .join('\n')
        )
        useToast().success('已复制素材链接')
      } else if (key === 'copy-title') {
        const base = photo.fileName.replace(/\.[^.]+$/, '')
        await window.api.photos.copyText(base)
        useToast().success('已复制标题', { description: base })
      } else if (key === 'copy-tags') {
        await window.api.photos.copyText(photo.tags.join(', '))
        useToast().success('已复制标签', { description: photo.tags.join(', ') })
      } else if (key === 'copy-url') {
        // 十八轮 P3：复制来源 URL
        if (photo.sourceUrl) {
          await window.api.photos.copyText(photo.sourceUrl)
          useToast().success('已复制来源 URL', { description: photo.sourceUrl })
        }
      } else if (key === 'copy-desc') {
        // 十八轮 P3：复制注释
        if (photo.description) {
          await window.api.photos.copyText(photo.description)
          useToast().success('已复制注释')
        }
      } else if (key === 'paste-tags') {
        const raw = await window.api.photos.getClipboardText()
        const tags = raw
          .split(/[\s,，、]+/)
          .map((t) => t.trim())
          .filter(Boolean)
        if (tags.length === 0) {
          useToast().warning('剪贴板中没有可用的标签', {
            description: '请先复制标签或输入标签文本'
          })
          return
        }
        for (const tag of tags) await actions.addTagToMany(ids, tag)
        useToast().success(`已粘贴 ${tags.length} 个标签`)
      } else if (key === 'duplicate') {
        const created = await window.api.photos.duplicate(photo.id)
        await loadAll()
        useToast().success('已创建副本', {
          description: created.fileName,
          action: {
            label: '在访达中打开',
            onClick: () => actions.revealInFolder([created])
          }
        })
      } else if (key === 'replace-file') {
        const result = await window.api.photos.replaceFile(photo.id)
        if (result.ok) {
          await loadAll()
          useToast().success('已替换文件', {
            description: '标签、评分和分类已保留，正在重建缩略图'
          })
        } else if (result.error !== '已取消') {
          useToast().error('替换失败', { description: result.error })
        }
      } else if (key === 'relink-file') {
        // F11：断链重新定位（主进程弹对话框选新文件换绑，元数据保留）
        try {
          const res = await window.api.storage.relinkPhoto(photo.id)
          if (res.ok) {
            await loadAll()
            useToast().success('已重新定位', {
              description: (res.photo as { filePath?: string } | undefined)?.filePath
            })
          } else if (res.error !== '已取消') {
            useToast().error('重新定位失败', { description: res.error })
          }
        } catch (error) {
          useToast().error('重新定位失败', { description: (error as Error).message })
        }
      } else if (key === 'gray-preview') {
        toggleGrayscale()
      } else if (key.startsWith('thumbbg-')) {
        // 十八轮 P3：缩略图背景切换
        const mode = key.slice(8) as 'auto' | 'white' | 'dark' | 'transparent'
        tabs.active.display.thumbBackground = mode
        const label = { auto: '自动', white: '白色', dark: '深色棋盘', transparent: '透明' }[mode]
        useToast().info(`缩略图背景：${label}`)
      } else if (key === 'cut') {
        clipboard.cutSelection(ids)
      } else if (key.startsWith('sub:convert:')) {
        // F3：转换为（默认参数直转；自定参数走弹窗）
        const child = key.slice('sub:convert:'.length)
        if (child === 'custom') convertIds.value = ids
        else void actions.convertTo(ids, child as 'webp' | 'png' | 'jpg' | 'avif')
      } else if (key === 'copy-folder-path') {
        // ④-3：复制所在文件夹路径。D-020 之后 file_path 是库内公共桶（images/2609），
        // 复制出去没有导航意义；知道原件出处就给出处，丢了桶这把钥匙也少给一把。
        const p = byIds(ids)[0]
        if (p) {
          const from = p.sourcePath || p.filePath
          const dir = from.slice(0, Math.max(from.lastIndexOf('/'), from.lastIndexOf('\\')))
          const ok = await window.api.photos.copyText(dir)
          if (ok) useToast().success('已复制文件夹路径', { description: dir })
        }
      } else if (key === 'copy-thumb') {
        const ok = await window.api.photos.copyThumbToClipboard(photo.id)
        if (ok) useToast().success('已复制缩略图', { description: '可在聊天/文档应用直接粘贴' })
        else useToast().error('复制失败', { description: '缩略图尚未生成或不可读' })
      } else if (key === 'copy-base64') {
        const r = await window.api.photos.copyBase64(photo.id)
        if (r.ok) useToast().success('已复制 Base64', { description: '原文件编码，5MB 以内' })
        else useToast().error('复制失败', { description: r.error })
      } else if (key === 'copy') {
        const paths = byIds(ids).map((p) => p.filePath)
        const ok = await window.api.photos.copyToClipboard(paths)
        if (ok)
          useToast().success(`已复制 ${paths.length} 个文件`, { description: '可在 Finder 粘贴' })
        else useToast().error('复制失败', { description: '文件不存在或已被移动' })
      } else if (key === 'move-lib') {
        requestPrompt({
          title: `移动 ${ids.length} 项到资源库`,
          label: '目标资源库名称',
          initialValue: '',
          confirmLabel: '移动',
          onSubmit: async (name) => {
            const res = await window.api.libraries.list()
            const target = res.libraries.find((l) => !l.active && l.name === name.trim())
            if (!target) {
              useToast().error('未找到该资源库', { description: name })
              return
            }
            const result = await window.api.libraries.moveTo(target.id, ids)
            useToast().success('移动完成', {
              description: `已移动 ${result.moved} 项；目标库已有重复跳过 ${result.skipped} 项`,
              action: {
                label: `前往「${target.name}」`,
                onClick: () => void window.api.libraries.switchTo(target.id)
              }
            })
            clearSelection()
            await loadAll()
          }
        })
      } else if (key === 'set-wallpaper' || key.startsWith('wallpaper-')) {
        // 父项走 auto（主进程按屏判定），子项强制某种策略
        const mode = key === 'set-wallpaper' ? 'auto' : key.slice('wallpaper-'.length)
        await wallpaper.set(photo, mode as WallpaperMode)
      } else if (key === 'add-folder') {
        actions.openFolderModal()
      } else if (key === 'export') {
        void actions.exportSelected(ids)
      } else if (key === 'export-csv') {
        void actions.exportCsv(ids)
      } else if (key === 'advanced') {
        inspectorExpanded.value = !inspectorExpanded.value
      } else if (key === 'refresh-thumb') {
        const r = await window.api.photos.reanalyzeAssets(ids, { thumbs: true, palette: false })
        if (r.ok > 0) {
          await loadAll()
          useToast().success(`已刷新 ${r.ok} 张缩略图`)
        } else useToast().error('刷新失败', { description: '没有可处理的图片/视频' })
      } else if (key === 'reanalyze-color') {
        const r = await window.api.photos.reanalyzeAssets(ids, { thumbs: false, palette: true })
        if (r.ok > 0) {
          await loadAll()
          useToast().success(`已重新分析 ${r.ok} 项的主色`)
        } else useToast().error('分析失败', { description: '没有可处理的图片/视频' })
      } else if (key === 'batch-rename') {
        // 批量重命名弹窗基于当前选中集（BatchRenameModal 消费 selection）
        batchRenameOpen.value = true
      } else if (key === 'ai-batch-meta') {
        // M3：位图走视觉链（每条带一次缩略图请求），其余素材并到文本链，两段串行、
        // 用量合并报；视觉未配置时维持文本链现状（位图会被「无文字信号」跳过）。
        const bitmapIds = byIds(ids)
          .filter((p) => p.kind === 'image')
          .map((p) => p.id)
        if (bitmapIds.length && visionReady.value) {
          void aiBatch.runVision(
            bitmapIds,
            ids.filter((id) => !bitmapIds.includes(id))
          )
        } else {
          void aiBatch.run(ids)
        }
      } else if (key === 'new-folder-with') {
        requestPrompt({
          title:
            ids.length > 1 ? `用所选项目新建文件夹（${ids.length} 项）` : '用所选项目新建文件夹',
          label: '文件夹名称',
          initialValue: '',
          confirmLabel: '创建',
          onSubmit: async (name) => {
            const folder = await window.api.photos.createPhotoFolder(name.trim(), null)
            await data.loadFolders()
            actions.addToFolder(folder.id, ids)
            useToast().success('文件夹已创建', {
              description: `已将 ${ids.length} 项添加至「${name.trim()}」`
            })
          }
        })
      } else if (key === 'reextract-cover') {
        const r = await window.api.photos.reextractVideoCover(ids)
        if (r.ok > 0) {
          await loadAll()
          useToast().success(`已重新抓取 ${r.ok} 张封面`)
        } else useToast().error('抓取失败', { description: '没有可处理的视频/GIF' })
      } else if (key === 'copy-frame') {
        const r = await window.api.photos.copyVideoFrame(photo.id)
        if (r.ok) useToast().success('画面已复制', { description: '可在聊天/文档应用粘贴' })
        else useToast().error('拷贝失败', { description: r.error })
      } else if (key === 'save-frame') {
        const r = await window.api.photos.saveVideoFrame(photo.id)
        if (r.ok) {
          await loadAll()
          useToast().success('画面已入库', { description: r.filePath?.split(/[\\/]/).pop() })
        } else useToast().error('保存失败', { description: r.error })
      } else if (key === 'collage') {
        const r = await window.api.photos.createCollage(ids)
        if (r.ok) {
          await loadAll()
          useToast().success('拼图已创建并入库', { description: r.filePath?.split(/[\\/]/).pop() })
        } else useToast().error('创建拼图失败', { description: r.error })
      } else if (key.startsWith('sub:reverse-search:')) {
        // 反向图搜（Eagle find > reverse）：主进程把位图写进系统剪贴板并打开引擎页
        const r = await window.api.photos.reverseImageSearch({
          id: photo.id,
          engineId: key.slice('sub:reverse-search:'.length)
        })
        if (r.ok) {
          useToast().success('图片已复制到剪贴板，请在打开的页面粘贴', {
            description: `引擎：${r.engine ?? ''} · 在页面搜索框 ⌘V`
          })
        } else {
          useToast().error('反向图搜失败', { description: r.error })
        }
      } else if (key === 'brief') {
        // 十八轮 P3：进入简报模式 F5
        briefMode.value = true
        onPreviewPhoto(photo)
      } else if (key === 'similar') {
        void scan.handleFindSimilar(photo.id)
      } else if (key === 'reveal') {
        actions.revealInFolder(byIds(ids))
      } else if (key.startsWith('reveal-app:')) {
        // 十八轮 P3：在第三方文件管理器中打开文件所在位置
        const fmName = key.slice(11)
        const fm = fileManagers.value.find((f) => f.name === fmName)
        if (fm) {
          const ok = await window.api.system.revealInApp(photo.filePath, fm.appPath)
          if (!ok) useToast().error('打开失败', { description: `无法在 ${fmName} 中打开` })
        }
      } else if (key === 'remove-from-folder' && filters.activeFolder.value) {
        actions.removeSelectedFromFolder(filters.activeFolder.value.id, ids)
      } else if (key === 'delete') {
        actions.handleDeleteIds(ids)
      }
    }
  }

  return { openBlankContextMenu, openPhotoContextMenu, handleMenuAction }
}
