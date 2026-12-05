import { describe, expect, it } from 'vitest'
import { humanizeError } from '../humanError'

describe('humanizeError', () => {
  it.each([
    ['ENOENT: no such file or directory', '不存在'],
    ['EACCES: permission denied', '权限'],
    ['ENOSPC: no space left on device', '空间不足'],
    ['EEXIST: file already exists', '同名'],
    ['EMFILE: too many open files', '打开的文件过多'],
    ['SQLITE_BUSY: database is locked', '占用'],
    ['SQLITE_CORRUPT: malformed database', '损坏'],
    ['fetch failed ECONNREFUSED', '不可达'],
    ['401 Unauthorized', '鉴权'],
    ['413 Payload Too Large', '超过限制'],
    ['ENOTDIR: not a directory', '路径类型'],
    ['PasswordException: encrypted PDF', '加密'],
    ['unsupported image decode failed', '不支持'],
    ['something odd', '未预期']
  ])('%s → 有原因与下一步', (message, keyword) => {
    const human = humanizeError(new Error(message), '导出失败')
    expect(human.title).toBe('导出失败')
    expect(human.reason).toContain(keyword)
    expect(human.next.length).toBeGreaterThan(4)
    expect(human.detail).toContain(message)
  })

  it('保留 error.code 供复制详情', () => {
    const err = Object.assign(new Error('boom'), { code: 'ENOSPC' })
    expect(humanizeError(err).code).toBe('ENOSPC')
  })
})
