/**
 * CSV 单元格转义（主进程导出 / 渲染层导出共用）。
 *
 * 除了引号/逗号/换行转义，还中和 Excel 公式注入：以 = + - @ 或制表符/回车
 * 开头的单元格前加单引号，避免文件名/标签/描述里的内容在 Excel 中被当公式执行。
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
