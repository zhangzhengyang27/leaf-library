/**
 * 代码片段编辑器语言映射（纯函数，便于单测）
 *
 * 片段模型里的 `language` 取值为自由字符串（内置选项见 SnippetsPage）：
 * 这里归一化常见别名并映射到 CodeMirror 5 的模式串/MIME。
 * 未识别的语言一律按纯文本处理，避免抛错打断编辑。
 */
export type SnippetLanguageNormalized =
  | 'plaintext'
  | 'javascript'
  | 'typescript'
  | 'vue'
  | 'python'
  | 'go'
  | 'rust'
  | 'sql'
  | 'shell'
  | 'json'
  | 'html'
  | 'css'
  | 'markdown'

export function normalizeSnippetLanguage(language?: string | null): SnippetLanguageNormalized {
  const value = (language ?? '').trim().toLowerCase()
  switch (value) {
    case 'javascript':
    case 'js':
    case 'jsx':
    case 'node':
      return 'javascript'
    case 'typescript':
    case 'ts':
    case 'tsx':
      return 'typescript'
    case 'vue':
      return 'vue'
    case 'python':
    case 'py':
      return 'python'
    case 'go':
    case 'golang':
      return 'go'
    case 'rust':
    case 'rs':
      return 'rust'
    case 'sql':
      return 'sql'
    case 'shell':
    case 'sh':
    case 'bash':
    case 'zsh':
    case 'powershell':
    case 'ps1':
      return 'shell'
    case 'json':
    case 'jsonc':
      return 'json'
    case 'html':
    case 'htm':
    case 'xml':
      return 'html'
    case 'css':
    case 'scss':
    case 'less':
      return 'css'
    case 'markdown':
    case 'md':
      return 'markdown'
    default:
      return 'plaintext'
  }
}

/** CodeMirror 5 模式/MIME；null 表示纯文本（不加载语法解析） */
export function snippetCodeMirrorMode(language?: string | null): string | null {
  switch (normalizeSnippetLanguage(language)) {
    case 'javascript':
      return 'javascript'
    case 'typescript':
      return 'text/typescript'
    case 'vue':
    case 'html':
      return 'htmlmixed'
    case 'python':
      return 'python'
    case 'go':
      return 'go'
    case 'rust':
      return 'rust'
    case 'sql':
      return 'sql'
    case 'shell':
      return 'shell'
    case 'json':
      return 'application/json'
    case 'css':
      return 'css'
    case 'markdown':
      return 'markdown'
    default:
      return null
  }
}

const LANGUAGE_LABELS: Record<SnippetLanguageNormalized, string> = {
  plaintext: '纯文本',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  vue: 'Vue',
  python: 'Python',
  go: 'Go',
  rust: 'Rust',
  sql: 'SQL',
  shell: 'Shell',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  markdown: 'Markdown'
}

export function snippetLanguageLabel(language?: string | null): string {
  return LANGUAGE_LABELS[normalizeSnippetLanguage(language)]
}

/** 是否应对该内容块启用 CodeMirror（富文本块的 value 是 HTML 源，保持文本框编辑） */
export function shouldUseCodeEditor(contentType?: string | null): boolean {
  return contentType !== 'rich'
}
