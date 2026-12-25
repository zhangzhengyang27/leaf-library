/**
 * F-03 · Office 文档轻量可视预览。
 *
 * 正文抽取（DocTextService）只解决"能搜到"，这里解决"能看懂"：
 * 用 officeparser 的 HTML 生成器把 docx/xlsx/pptx/odt/ods/odp/rtf/epub 转成
 * 无脚本 HTML，再经 sanitize-html 白名单后交给渲染层沙箱 iframe。
 *
 * 安全边界：
 * - 只接收已入库的 photo id，路径由主进程按库内记录取，渲染层不能传任意路径；
 * - HTML 里所有脚本/表单/外链一律剥掉，iframe 再用 sandbox="" 封死；
 * - 输出上限 4MB，避免超大表格把渲染层卡死。
 */
import { statSync } from 'node:fs'
import sanitizeHtml from 'sanitize-html'
import { convert } from 'officeparser'

const MAX_SOURCE_BYTES = 64 * 1024 * 1024
const MAX_HTML_CHARS = 4 * 1024 * 1024

export type OfficePreviewResult =
  { ok: true; html: string; warnings: string[] } | { ok: false; error: string }

export async function renderOfficePreviewHtml(filePath: string): Promise<OfficePreviewResult> {
  try {
    const size = statSync(filePath).size
    if (size > MAX_SOURCE_BYTES) {
      return { ok: false, error: '文件超过 64MB，已跳过可视预览；可在系统应用中打开' }
    }
  } catch (err) {
    return { ok: false, error: `读取文件失败：${(err as Error).message}` }
  }

  try {
    const result = await convert(filePath, 'html', {
      generatorConfig: { includeImages: false }
    })
    const raw = String(result.value ?? '')
    if (!raw.trim()) return { ok: false, error: '文档没有可显示的正文' }
    const clipped = raw.length > MAX_HTML_CHARS
    const html = sanitizeHtml(clipped ? raw.slice(0, MAX_HTML_CHARS) : raw, {
      allowedTags: [
        'a',
        'b',
        'blockquote',
        'br',
        'code',
        'div',
        'em',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'hr',
        'i',
        'li',
        'ol',
        'p',
        'pre',
        's',
        'span',
        'strong',
        'sub',
        'sup',
        'table',
        'tbody',
        'td',
        'tfoot',
        'th',
        'thead',
        'tr',
        'u',
        'ul'
      ],
      allowedAttributes: {
        '*': ['style', 'colspan', 'rowspan', 'align', 'valign'],
        a: ['href']
      },
      allowedSchemes: [],
      disallowedTagsMode: 'discard'
    })
    return {
      ok: true,
      html,
      warnings: clipped ? ['文档较大，预览只显示前 4MB 内容'] : []
    }
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase()
    if (/password|encrypt|protected|密码/.test(msg)) {
      return { ok: false, error: '文档受密码保护，无法在应用内预览；可用系统应用打开后另存' }
    }
    return { ok: false, error: `文档解析失败：${(err as Error).message}` }
  }
}
