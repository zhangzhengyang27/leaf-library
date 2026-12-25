/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { ref, computed, watch } from 'vue'
import { isArchiveFile } from '@shared/assetTypes'
import type { Photo } from '../../../types/photo'

export function usePhotoPreviewZip(props: { photo: Photo | null }) {
  const isZip = computed(() => isArchiveFile(props.photo?.fileName ?? ''))
  const zipEntries = ref<Array<{ name: string; size: number; isDir: boolean; encrypted: boolean }>>(
    []
  )
  const zipSelected = ref('')
  const zipPreview = ref<{ mime: string; dataUrl: string; text?: string } | null>(null)
  const zipMsg = ref('')
  /** F-11：当前嵌套 ZIP 路径（相对外层 zip 的条目链，最多 3 层） */
  const zipChain = ref<string[]>([])
  const zipBreadcrumb = computed(() =>
    [props.photo?.fileName ?? 'ZIP', ...zipChain.value].join(' / ')
  )

  function fmtZipSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
    return `${(bytes / 1048576).toFixed(1)} MB`
  }

  async function loadZipEntries(photoId: string, parentPath = ''): Promise<void> {
    zipEntries.value = []
    zipSelected.value = ''
    zipPreview.value = null
    zipMsg.value = ''
    try {
      const res = await window.api.photos.listZipEntries(photoId, parentPath || undefined)
      // 竞态守卫（审查 P2-16）：await 期间可能已切换素材/目录，过期响应不得覆盖新状态
      if (props.photo?.id !== photoId) return
      if (res.ok) zipEntries.value = res.entries.filter((e) => !e.isDir)
      else zipMsg.value = res.error ?? '读取失败'
    } catch (err) {
      if (props.photo?.id === photoId) zipMsg.value = (err as Error).message || '读取失败'
    }
  }

  watch(
    [() => props.photo?.id, isZip],
    async ([photoId, isZipAsset]) => {
      zipChain.value = []
      if (!photoId || !isZipAsset) {
        zipEntries.value = []
        zipSelected.value = ''
        zipPreview.value = null
        zipMsg.value = ''
        return
      }
      await loadZipEntries(photoId)
    },
    { immediate: true }
  )

  async function onZipEntry(e: { name: string; size: number; encrypted?: boolean }): Promise<void> {
    const photoId = props.photo!.id
    zipSelected.value = e.name
    zipPreview.value = null
    if (e.encrypted) {
      zipMsg.value = '该条目已加密，Leaf 暂不支持解密预览；请解压后导入原文件'
      return
    }
    // F-11：进入嵌套 ZIP，右侧列表切换到内层条目
    if (/\.zip$/i.test(e.name)) {
      if (zipChain.value.length >= 3) {
        zipMsg.value = '嵌套层级超过 3 层，请解压外层后浏览'
        return
      }
      zipChain.value = [...zipChain.value, e.name]
      await loadZipEntries(photoId, zipChain.value.join('/'))
      return
    }
    zipMsg.value = '提取中…'
    try {
      const res = await window.api.photos.extractZipEntry(
        photoId,
        e.name,
        zipChain.value.join('/') || undefined
      )
      // 双重守卫：素材已切换或用户已选中其它条目时丢弃过期响应（审查 P2-16）
      if (props.photo?.id !== photoId || zipSelected.value !== e.name) return
      if (res.ok && res.dataUrl && res.mime) {
        zipMsg.value = ''
        // UTF-8 安全解码（atob 产出的是 latin1 串，中文文本会乱码）
        let text: string | undefined
        if (res.mime === 'text/plain') {
          const bin = atob(res.dataUrl.split(',')[1] ?? '')
          text = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
        }
        zipPreview.value = { mime: res.mime, dataUrl: res.dataUrl, text }
      } else {
        zipMsg.value = res.error ?? '无法预览该文件'
      }
    } catch (err) {
      if (props.photo?.id === photoId) zipMsg.value = (err as Error).message || '提取失败'
    }
  }

  async function goZipUp(): Promise<void> {
    if (!props.photo || zipChain.value.length === 0) return
    zipChain.value = zipChain.value.slice(0, -1)
    await loadZipEntries(props.photo.id, zipChain.value.join('/'))
  }
  return {
    isZip,
    zipEntries,
    zipSelected,
    zipPreview,
    zipMsg,
    zipChain,
    zipBreadcrumb,
    fmtZipSize,
    loadZipEntries,
    onZipEntry,
    goZipUp
  }
}
