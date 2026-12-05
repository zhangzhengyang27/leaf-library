/**
 * F-05：渲染层共享的系统字体族集合。
 * 主进程已做扫盘缓存；这里再合并并发请求，避免网格里每个字体缩略图各发一次 IPC。
 */
let pending: Promise<Set<string>> | null = null

function normalize(family: string): string {
  return family.trim().toLowerCase()
}

export function getInstalledFontFamilies(): Promise<Set<string>> {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => window.api.photos.installedFontFamilies())
      .then((list) => new Set(list.map(normalize)))
      .catch(() => new Set<string>())
  }
  return pending
}

export function isFamilyInstalled(families: Set<string>, family: string): boolean {
  return families.has(normalize(family))
}

/** 测试用 */
export function resetInstalledFontFamiliesCache(): void {
  pending = null
}
