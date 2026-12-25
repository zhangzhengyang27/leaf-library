import { describe, expect, it } from 'vitest'
import {
  AI_CHAT_ACTIONS,
  buildActionPrompt,
  formatContextForPrompt,
  formatFrontmostContext,
  getAiChatAction,
  titleFromMessages,
  trimAiChatHistory,
  type AiChatMessage
} from '../aiChat'

describe('frond aiChat shared helpers', () => {
  it('exposes quick actions and looks them up by id', () => {
    expect(AI_CHAT_ACTIONS.map((a) => a.id)).toEqual([
      'summarize',
      'translate',
      'polish',
      'explain',
      'todos'
    ])
    expect(getAiChatAction('summarize')?.label).toBe('总结')
    expect(getAiChatAction('missing')).toBeUndefined()
  })

  it('builds action prompts with optional extra instruction', () => {
    const prompt = buildActionPrompt('summarize', '正文内容', '不超过三句话')
    expect(prompt).toContain('总结')
    expect(prompt).toContain('补充要求：不超过三句话')
    expect(prompt).toContain('正文内容')
    expect(buildActionPrompt('unknown', 'a', 'b')).toBe('b\n\na')
  })

  it('formats context blocks only when text exists', () => {
    expect(formatContextForPrompt(null)).toBe('')
    expect(formatContextForPrompt({ kind: 'none', label: '无', text: '' })).toBe('')
    expect(formatContextForPrompt({ kind: 'clipboard', label: '剪贴板', text: ' hello ' })).toBe(
      '【上下文：剪贴板】\nhello\n【上下文结束】'
    )
  })

  it('derives a compact session title from the first user message', () => {
    expect(titleFromMessages([])).toBe('新对话')
    expect(titleFromMessages([{ role: 'assistant', content: 'hi' }])).toBe('新对话')
    expect(
      titleFromMessages([
        { role: 'user', content: '  帮我   总结\n这段很长的文字  ' },
        { role: 'assistant', content: '...' }
      ])
    ).toBe('帮我 总结 这段很长的文字')
    const long = titleFromMessages([{ role: 'user', content: '一'.repeat(40) }])
    expect(long.length).toBe(25)
    expect(long.endsWith('…')).toBe(true)
  })

  it('trims history by char budget while keeping most recent messages', () => {
    const mk = (i: number, content: string): AiChatMessage => ({
      id: `m${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content,
      createdAt: i
    })
    const history = [mk(0, 'a'.repeat(800)), mk(1, 'b'.repeat(800)), mk(2, 'latest')]
    const trimmed = trimAiChatHistory(history, 1000)
    expect(trimmed[trimmed.length - 1]?.content).toBe('latest')
    expect(trimmed.some((m) => m.content === 'a'.repeat(800))).toBe(false)
  })

  it('drops system messages and keeps tool linkage when trimming', () => {
    const messages: AiChatMessage[] = [
      { id: 's', role: 'system', content: 'sys', createdAt: 0 },
      {
        id: 'a',
        role: 'assistant',
        content: '',
        createdAt: 1,
        toolCalls: [{ id: 'c1', name: 'list_notes', arguments: '{}' }]
      },
      {
        id: 't',
        role: 'tool',
        content: '[]',
        createdAt: 2,
        toolCallId: 'c1',
        toolName: 'list_notes'
      }
    ]
    const trimmed = trimAiChatHistory(messages)
    expect(trimmed.map((m) => m.role)).toEqual(['assistant', 'tool'])
    expect(trimmed[0]?.toolCalls?.[0]?.id).toBe('c1')
    expect(trimmed[1]?.toolCallId).toBe('c1')
  })

  it('formats frontmost context', () => {
    expect(formatFrontmostContext({ ok: false, appName: null, windowTitle: null })).toBe('')
    expect(formatFrontmostContext({ ok: true, appName: 'Safari', windowTitle: 'Docs' })).toBe(
      'Safari — Docs'
    )
    expect(formatFrontmostContext({ ok: true, appName: 'Finder', windowTitle: null })).toBe(
      'Finder'
    )
  })
})
