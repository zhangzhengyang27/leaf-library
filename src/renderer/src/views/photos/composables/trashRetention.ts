/** B-13：回收站保留期（本地记忆；0 = 永久保留） */
export const TRASH_RETENTION_KEY = 'leaf.trash.retention-days'

export const TRASH_RETENTION_OPTIONS = [
  { value: 0, label: '永久保留' },
  { value: 30, label: '30 天' },
  { value: 60, label: '60 天' },
  { value: 90, label: '90 天' }
]

export function loadTrashRetentionDays(): number {
  try {
    const n = Number(localStorage.getItem(TRASH_RETENTION_KEY))
    return [0, 30, 60, 90].includes(n) ? n : 0
  } catch {
    return 0
  }
}

export function saveTrashRetentionDays(days: number): void {
  try {
    localStorage.setItem(TRASH_RETENTION_KEY, String(days))
  } catch {
    /* 忽略 */
  }
}
