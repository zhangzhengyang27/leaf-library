/**
 * D-04：搜索别名开关（本机偏好，默认开）。
 *
 * 关闭后主进程只做原词/原标记匹配，不再扩展拼音、繁简、同义词与拼写纠错。
 */
const KEY = 'leaf.search.alias'

export function isSearchAliasEnabled(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

export function setSearchAliasEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(KEY, enabled ? '1' : '0')
  } catch {
    /* 配额满：保持默认开，不打断设置页 */
  }
}
