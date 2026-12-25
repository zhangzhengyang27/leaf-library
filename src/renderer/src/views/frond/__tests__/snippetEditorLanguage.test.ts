import { describe, expect, it } from 'vitest'
import {
  normalizeSnippetLanguage,
  shouldUseCodeEditor,
  snippetCodeMirrorMode,
  snippetLanguageLabel
} from '../snippetEditorLanguage'

describe('snippetEditorLanguage', () => {
  it('归一化常见语言别名，未知/空值回退纯文本', () => {
    expect(normalizeSnippetLanguage('TS')).toBe('typescript')
    expect(normalizeSnippetLanguage(' bash ')).toBe('shell')
    expect(normalizeSnippetLanguage('Vue')).toBe('vue')
    expect(normalizeSnippetLanguage('md')).toBe('markdown')
    expect(normalizeSnippetLanguage('')).toBe('plaintext')
    expect(normalizeSnippetLanguage(null)).toBe('plaintext')
    expect(normalizeSnippetLanguage('brainfuck')).toBe('plaintext')
  })

  it('映射到 CodeMirror 5 模式/MIME', () => {
    expect(snippetCodeMirrorMode('javascript')).toBe('javascript')
    expect(snippetCodeMirrorMode('typescript')).toBe('text/typescript')
    expect(snippetCodeMirrorMode('json')).toBe('application/json')
    expect(snippetCodeMirrorMode('vue')).toBe('htmlmixed')
    expect(snippetCodeMirrorMode('html')).toBe('htmlmixed')
    expect(snippetCodeMirrorMode('python')).toBe('python')
    expect(snippetCodeMirrorMode('go')).toBe('go')
    expect(snippetCodeMirrorMode('rust')).toBe('rust')
    expect(snippetCodeMirrorMode('sql')).toBe('sql')
    expect(snippetCodeMirrorMode('shell')).toBe('shell')
    expect(snippetCodeMirrorMode('css')).toBe('css')
    expect(snippetCodeMirrorMode('markdown')).toBe('markdown')
    expect(snippetCodeMirrorMode('plaintext')).toBeNull()
    expect(snippetCodeMirrorMode('unknown-lang')).toBeNull()
  })

  it('语言显示名与编辑器启用判断', () => {
    expect(snippetLanguageLabel('ts')).toBe('TypeScript')
    expect(snippetLanguageLabel('unknown')).toBe('纯文本')
    expect(shouldUseCodeEditor('text')).toBe(true)
    expect(shouldUseCodeEditor(undefined)).toBe(true)
    expect(shouldUseCodeEditor('rich')).toBe(false)
  })
})
