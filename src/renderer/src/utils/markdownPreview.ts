/**
 * Markdown 预览渲染（F4）：markdown-it 解析 → highlight.js 上色 → DOMPurify 白名单清洗。
 *
 * 三层各管一件事，顺序不能换：剪藏/下载来的 .md 属不可信输入，清洗必须是最后一道闸。
 * 这里刻意用浏览器原生 DOM 实现的 DOMPurify，而不是 sanitize-html——后者会引入
 * path / fs / url 等 Node 内置模块，渲染层打包时会被 Vite 外部化并刷一屏控制台警告。
 */
import MarkdownIt from 'markdown-it'
import taskLists from 'markdown-it-task-lists'
import hljs from 'highlight.js/lib/common'
import DOMPurify from 'dompurify'

/** 只放行高亮器与语言标记会产生的 class，别把「攻击者可控的 class 名」当免费属性放进来 */
const SAFE_CLASS = /^(?:hljs-[a-z0-9_-]+|language-[a-z0-9+#._-]+)$/

/** 与旧 sanitize-html 白名单保持等价的标签集合，另加 GFM 任务列表所需 input */
const ALLOWED_TAGS = [
  'address',
  'article',
  'aside',
  'footer',
  'header',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hgroup',
  'main',
  'nav',
  'section',
  'blockquote',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'hr',
  'li',
  'menu',
  'ol',
  'p',
  'pre',
  'ul',
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'data',
  'dfn',
  'em',
  'i',
  'kbd',
  'mark',
  'q',
  'rb',
  'rp',
  'rt',
  'rtc',
  'ruby',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
  'wbr',
  'caption',
  'col',
  'colgroup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'img',
  'del',
  'ins',
  'input'
]

const ALLOWED_ATTR = [
  'href',
  'name',
  'target',
  'title',
  'rel',
  'src',
  'srcset',
  'alt',
  'width',
  'height',
  'loading',
  'class',
  'type',
  'checked',
  'disabled'
]

const EXPLICIT_SCHEME = /^([a-z][a-z0-9+.-]*):/i

function isSafeLinkHref(raw: string): boolean {
  const value = raw.trim()
  if (!value || value.startsWith('//')) return false
  const scheme = EXPLICIT_SCHEME.exec(value)?.[1]
  if (!scheme) return true // 相对路径 / 锚点 / 查询串：与旧白名单一致
  return /^(?:https?|mailto)$/i.test(scheme)
}

function isSafeImageSrc(raw: string): boolean {
  const value = raw.trim()
  if (!value || value.startsWith('//')) return false
  if (/^data:image\//i.test(value)) return true
  const scheme = EXPLICIT_SCHEME.exec(value)?.[1]
  if (!scheme) return true
  return /^https?$/i.test(scheme)
}

function isSafeSrcset(raw: string): boolean {
  return raw.split(',').every((candidate) => {
    const url = candidate.trim().split(/\s+/)[0]
    return !url || isSafeImageSrc(url)
  })
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const element = node as Element
  const tag = element.tagName?.toLowerCase()
  if (!tag) return

  if (tag === 'a') {
    const href = element.getAttribute('href')
    if (href === null || !isSafeLinkHref(href)) {
      element.removeAttribute('href')
      element.removeAttribute('target')
      element.removeAttribute('rel')
    } else {
      // 链接一律 _blank：https 走 setWindowOpenHandler → 系统浏览器；
      // 相对链接等会被 window-open handler 拒绝，不会把主窗口 SPA 导航走
      element.setAttribute('target', '_blank')
      element.setAttribute('rel', 'noopener noreferrer')
    }
  }

  if (tag === 'img') {
    const src = element.getAttribute('src')
    if (src !== null && !isSafeImageSrc(src)) element.removeAttribute('src')
    const srcset = element.getAttribute('srcset')
    if (srcset !== null && !isSafeSrcset(srcset)) element.removeAttribute('srcset')
  }

  if (tag === 'input') {
    if ((element.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') {
      element.remove()
      return
    }
    element.setAttribute('disabled', '')
  }

  if (tag === 'code' || tag === 'pre' || tag === 'span') {
    const cls = element.getAttribute('class')
    if (cls !== null) {
      const kept = cls.split(/\s+/).filter((c) => SAFE_CLASS.test(c))
      if (kept.length) element.setAttribute('class', kept.join(' '))
      else element.removeAttribute('class')
    }
  } else {
    element.removeAttribute('class')
  }
})

const md = new MarkdownIt({
  // 允许内联 HTML：技术笔记里 <br>/<details> 常见，能不能留由下面的白名单裁决
  html: true,
  linkify: true,
  // 关掉 typographer：它把 -- 变成 –、把直引号变弯引号，代码语境里那是字面量
  typographer: false,
  breaks: false,
  highlight(code, lang) {
    // 返回空串 = 让 markdown-it 自己转义输出 <pre><code>，不在此处插手
    if (!lang) return ''
    const target = hljs.getLanguage(lang) ? lang : undefined
    if (!target) return ''
    try {
      return hljs.highlight(code, { language: target, ignoreIllegals: true }).value
    } catch {
      return ''
    }
  }
})

// GFM 任务列表：markdown-it 核心不带这条，不补上 `- [x]` 会退回纯文本
// （复选框保持 disabled——预览不是编辑器）
md.use(taskLists)

/** 渲染 Markdown 为可安全 v-html 的 HTML 片段 */
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(md.render(source), {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false
  })
}
