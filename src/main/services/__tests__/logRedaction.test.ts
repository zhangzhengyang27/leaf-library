// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { redactLogEntry, redactLogText } from '../logRedaction'

const home = 'C:\\Users\\alice'
const userData = 'C:\\Users\\alice\\AppData\\Roaming\\Leaf'

describe('I-13 log redaction', () => {
  it('home / userData 路径替换为 ~ / <userData>（含正反斜杠变体）', () => {
    expect(redactLogText(`failed at ${home}\\Pictures\\a.png`, { homeDir: home })).toBe(
      'failed at ~\\Pictures\\a.png'
    )
    expect(redactLogText('failed at C:/Users/alice/Pictures/a.png', { homeDir: home })).toBe(
      'failed at ~/Pictures/a.png'
    )
    expect(redactLogText(`db=${userData}\\leaf.db`, { userDataDir: userData })).toBe(
      'db=<userData>\\leaf.db'
    )
  })

  it('URL 查询串里的 token/api_key/secret/signature 被替换，普通参数保留', () => {
    const input = 'GET https://x.test/a?token=abc123&q=cat&api_key=sk-1&signature=sig%2B1&page=2'
    expect(redactLogText(input)).toBe(
      'GET https://x.test/a?token=<redacted>&q=cat&api_key=<redacted>&signature=<redacted>&page=2'
    )
  })

  it('Authorization 头 / Bearer token 被替换', () => {
    expect(redactLogText('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig')).toBe(
      'Authorization: Bearer <redacted>'
    )
    expect(redactLogText('curl -H "Bearer abcdefghijklmnop"')).toBe('curl -H "Bearer <redacted>"')
  })

  it('entry 的 msg 和 stack 都脱敏，ts/level/scope 不动', () => {
    const e = redactLogEntry(
      {
        ts: 1,
        level: 'error',
        scope: 'test',
        msg: `open ${home}\\a.png?token=abc`,
        stack: `Error: x\n at ${home}\\a.ts:1:1`
      },
      { homeDir: home }
    )
    expect(e.ts).toBe(1)
    expect(e.level).toBe('error')
    expect(e.scope).toBe('test')
    expect(e.msg).toBe('open ~\\a.png?token=<redacted>')
    expect(e.stack).toContain('~\\a.ts:1:1')
  })

  it('无上下文时也不把普通短词误伤', () => {
    expect(redactLogText('token bucket full; key=value')).toBe('token bucket full; key=value')
  })
})
