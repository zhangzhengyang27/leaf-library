// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { SUPPORTED_LOCALES, i18n, messages, setLocale } from '../i18n'

function keysOf(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k
    return v && typeof v === 'object' ? keysOf(v as Record<string, unknown>, path) : [path]
  })
}

afterEach(() => setLocale('zh-CN'))

describe('L-11 · i18n 框架', () => {
  it('四种语言 key 结构与简体中文一致（新增语言漏 key 会在 CI 红）', () => {
    const base = keysOf(messages['zh-CN']).sort()
    for (const l of SUPPORTED_LOCALES) {
      expect(keysOf(messages[l.code]).sort(), l.code).toEqual(base)
    }
  })

  it('切换 locale 立即生效，并写入 localStorage', () => {
    setLocale('en')
    expect(i18n.global.t('common.all')).toBe('All')
    expect(localStorage.getItem('leaf.locale')).toBe('en')
    setLocale('ja')
    expect(i18n.global.t('routes.photos')).toBe('ライブラリ')
  })

  it('缺失 key 时回退简体中文（fallbackLocale）', () => {
    expect(i18n.global.fallbackLocale.value).toBe('zh-CN')
    const prev = messages.en
    try {
      // 模拟英文翻译尚未补齐某个 key
      i18n.global.setLocaleMessage('en', {
        routes: { photos: 'Library' }
      } as unknown as typeof messages.en)
      setLocale('en')
      expect(i18n.global.t('routes.snippets')).toBe('代码片段')
    } finally {
      i18n.global.setLocaleMessage('en', prev)
    }
  })
})
