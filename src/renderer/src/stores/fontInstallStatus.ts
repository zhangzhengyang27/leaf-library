/**
 * 字体库「安装态」共享缓存（筛选列 + 缩略图徽标共用）。
 *
 * 主进程/数据库没有字体 family 与系统安装态字段（DB 只存文件元数据），
 * 安装态只能由渲染层通过 fontInfo + installedFontFamilies 比对得到。
 * 这里按 photo.id 做会话级缓存：同一字体只解析一次，网格缩略图与筛选/计数
 * 复用同一份结果，避免重复 IPC 与两处判定不一致。
 */
import { reactive } from 'vue'
import { isFontFile } from '@shared/assetTypes'
import { getInstalledFontFamilies, isFamilyInstalled } from '@renderer/utils/installedFonts'

export type FontInstallState = 'installed' | 'not-installed' | 'unknown'

export interface FontInstallRecord {
  state: FontInstallState
  /** 字体展示名（family + 非 Regular 的 subfamily）；解析失败时缺省 */
  label?: string
}

export interface FontPhotoLike {
  id: string
  filePath: string
  fileName: string
}

const MAX_CONCURRENCY = 4

const records = reactive(new Map<string, FontInstallRecord>())
const queue: FontPhotoLike[] = []
const queuedIds = new Set<string>()
const inflightIds = new Set<string>()
let activeCount = 0

export function getFontInstallRecord(photoId: string): FontInstallRecord | undefined {
  return records.get(photoId)
}

export function getFontInstallState(photoId: string): FontInstallState | undefined {
  return records.get(photoId)?.state
}

function pump(): void {
  while (activeCount < MAX_CONCURRENCY && queue.length > 0) {
    const photo = queue.shift() as FontPhotoLike
    queuedIds.delete(photo.id)
    inflightIds.add(photo.id)
    activeCount++
    void resolveOne(photo).finally(() => {
      activeCount--
      inflightIds.delete(photo.id)
      pump()
    })
  }
}

async function resolveOne(photo: FontPhotoLike): Promise<void> {
  try {
    const info = await window.api.photos.fontInfo(photo.filePath)
    if (!info?.familyName) {
      records.set(photo.id, { state: 'unknown' })
      return
    }
    const label =
      info.subfamilyName && !/^regular$/i.test(info.subfamilyName)
        ? `${info.familyName} ${info.subfamilyName}`
        : info.familyName
    const families = await getInstalledFontFamilies()
    records.set(photo.id, {
      state: isFamilyInstalled(families, info.familyName) ? 'installed' : 'not-installed',
      label
    })
  } catch {
    records.set(photo.id, { state: 'unknown' })
  }
}

/**
 * 请求补齐指定素材的字体安装态。只处理字体类素材；已知/排队/在飞的 id 不重复入队。
 * 结果异步写回响应式 records，调用方 computed 会自动重算。
 */
export function ensureFontInstalledStatuses(photos: readonly FontPhotoLike[]): void {
  let added = false
  for (const photo of photos) {
    if (!isFontFile(photo.fileName)) continue
    if (records.has(photo.id) || queuedIds.has(photo.id) || inflightIds.has(photo.id)) continue
    queue.push(photo)
    queuedIds.add(photo.id)
    added = true
  }
  if (added) pump()
}

/** 测试用：清空会话缓存与队列（在飞请求落地时会按 id 写回，测试应等待其结束） */
export function resetFontInstallStatusCache(): void {
  records.clear()
  queue.length = 0
  queuedIds.clear()
}
