/**
 * LibraryPanel 文件夹操作：移动/克隆/自动标签对话框/剪贴板工具。
 */
import { ref } from 'vue'
import { useToast } from '@composables/useToast'
import type { PhotoFolder } from '../../../types/photo'

export interface LibraryPanelFolderOpsDeps {
  data: {
    folders: { readonly value: PhotoFolder[] }
    loadFolders: () => unknown
  }
  tabs: {
    retitleByViewPrefix: (prefix: string, id: string, name: string) => void
  }
  router: {
    push: (path: string) => unknown
  }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 组合式/工厂返回对象由实现推导
export function useLibraryPanelFolderOps(deps: LibraryPanelFolderOpsDeps) {
  const { data, tabs, router } = deps
  /** 二十四轮：fid 是否为 targetId 的祖先（move 子菜单排除自身后代，防环） */
  function isDescendantFolder(targetId: string, fid: string): boolean {
    let pid: string | null | undefined = fid
    const seen = new Set<string>()
    while (pid && !seen.has(pid)) {
      if (pid === targetId) return true
      seen.add(pid)
      pid = data.folders.value.find((f) => f.id === pid)?.parentId ?? null
    }
    return false
  }

  /** 二十四轮：移动文件夹（改父级） */
  function moveFolder(fid: string, target: string | null): void {
    void window.api.photos
      .movePhotoFolder(fid, target)
      .then(() => {
        void data.loadFolders()
        useToast().success(target ? '文件夹已移动' : '已移动到根目录')
      })
      .catch((err: Error) => useToast().error('移动失败', { description: err.message }))
  }

  /** 二十四轮：克隆文件夹（复制名称+「 副本」、描述、颜色、图标、视图覆盖、自动标签） */
  async function cloneFolder(fid: string): Promise<void> {
    const f = data.folders.value.find((x) => x.id === fid)
    if (!f) return
    try {
      const created = await window.api.photos.createPhotoFolder(`${f.name} 副本`, f.parentId)
      if (f.description) await window.api.photos.setFolderDescription(created.id, f.description)
      if (f.color) await window.api.photos.setFolderColor(created.id, f.color)
      if (f.icon) await window.api.photos.setFolderIcon(created.id, f.icon)
      if (f.viewLayout || f.viewSort || f.viewDisplay) {
        await window.api.photos.setFolderViewSettings(created.id, {
          layout: f.viewLayout ?? null,
          sort: f.viewSort ?? null,
          display: f.viewDisplay ?? null
        })
      }
      const autoTags = await window.api.photos.getFolderAutoTags(fid)
      if (autoTags.length > 0) await window.api.photos.setFolderAutoTags(created.id, autoTags)
      await data.loadFolders()
      useToast().success('文件夹已克隆', { description: created.name })
    } catch (error) {
      useToast().error('克隆失败', { description: (error as Error).message })
    }
  }

  /** 二十四轮：自动标签可视化编辑器（Eagle 设置自动标签对话框） */
  const autoTagFolder = ref<PhotoFolder | null>(null)
  function openAutoTagDialog(fid: string): void {
    autoTagFolder.value = data.folders.value.find((f) => f.id === fid) ?? null
  }
  /** 编辑器保存后：刷新列表；若在对话框里改了名，同步当前视图标题 */
  function onAutoTagChanged(newName: string): void {
    const fid = autoTagFolder.value?.id
    void data.loadFolders()
    if (fid && newName && newName !== autoTagFolder.value?.name) {
      tabs.retitleByViewPrefix('folder:', fid, newName)
    }
    autoTagFolder.value = null
  }

  /** 二十四轮：复制文本到剪贴板（navigator.clipboard 失败时回退 execCommand） */
  async function copyText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        ta.remove()
        return ok
      } catch {
        return false
      }
    }
  }

  function openTagManager(): void {
    void router.push('/tags')
  }

  return {
    isDescendantFolder,
    moveFolder,
    cloneFolder,
    autoTagFolder,
    openAutoTagDialog,
    onAutoTagChanged,
    copyText,
    openTagManager
  }
}
