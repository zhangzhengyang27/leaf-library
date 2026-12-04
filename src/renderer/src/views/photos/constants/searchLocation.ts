/**
 * D-08：搜索位置（全库 / 当前视图与筛选）。
 *
 * 默认全库：搜索池由主进程 FTS 下推，支持分页与高级语法。
 * 当前：在已加载的 currentPool 上做客户端匹配，天然带当前文件夹/智能夹/快筛条件；
 * 代价是大库只覆盖已加载窗口（与高级语法回退路径同一边界）。
 */
import { ref } from 'vue'

export type SearchLocation = 'library' | 'current'

const KEY = 'leaf.search-location'

function load(): SearchLocation {
  try {
    return localStorage.getItem(KEY) === 'current' ? 'current' : 'library'
  } catch {
    return 'library'
  }
}

export const searchLocation = ref<SearchLocation>(load())

export function setSearchLocation(next: SearchLocation): void {
  searchLocation.value = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* 存储满时只在本会话生效 */
  }
}
