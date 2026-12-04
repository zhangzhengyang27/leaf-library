import { ref } from 'vue'
import type { ImportReport } from '@shared/importTypes'
import type { Photo } from '@renderer/types/photo'

/**
 * C-15：导入结果面板（模块级单例）
 *
 * 导入入口把主进程的逐文件结果交进来；面板负责展示失败清单、重试失败项、
 * 导出 CSV。重试回调由发起导入的入口注入（文件/文件夹两种入口的落点不同）。
 */
const report = ref<ImportReport<Photo> | null>(null)
const open = ref(false)
let retryHandler: ((paths: string[]) => Promise<void>) | null = null

function csvCell(v: string): string {
  const s = String(v ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function useImportReport(): {
  report: typeof report
  open: typeof open
  present: (next: ImportReport<Photo>, retry?: (paths: string[]) => Promise<void>) => boolean
  close: () => void
  retryFailed: () => Promise<void>
  exportCsv: () => void
} {
  const present = (
    next: ImportReport<Photo>,
    retry?: (paths: string[]) => Promise<void>
  ): boolean => {
    // 全部成功且未截断时不打扰用户；有任何一个失败/截断才拉起面板
    if (next.failures.length === 0 && !next.truncated && next.failedPaths.length === 0) {
      return false
    }
    report.value = next
    retryHandler = retry ?? null
    open.value = true
    return true
  }

  const close = (): void => {
    open.value = false
  }

  const retryFailed = async (): Promise<void> => {
    const paths = Array.from(
      new Set((report.value?.failures ?? []).map((f) => f.path).filter(Boolean))
    )
    if (!retryHandler || paths.length === 0) return
    const fn = retryHandler
    open.value = false
    await fn(paths)
  }

  const exportCsv = (): void => {
    const r = report.value
    if (!r) return
    const rows = [
      ['path', 'reason'],
      ...r.failures.map((f) => [f.path, f.reason]),
      ...r.failedPaths.map((f) => [f.path, `扫描：${f.reason}`])
    ]
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
    // 带 BOM，Excel 打开中文不乱码
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `leaf-import-failures-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return { report, open, present, close, retryFailed, exportCsv }
}
