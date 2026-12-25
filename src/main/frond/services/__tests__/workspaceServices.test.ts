import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ClipboardHistoryStore } from '../../services/ClipboardHistoryService'

describe('ClipboardHistoryStore', () => {
  it('加密落盘、去重置顶、搜索、清空保留置顶', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-clip-'))
    try {
      const store = new ClipboardHistoryStore({
        dir,
        maxItems: 5,
        encrypt: (t) => 'enc:' + Buffer.from(t, 'utf8').toString('base64'),
        decrypt: (c) => Buffer.from(c.slice(4), 'base64').toString('utf8')
      })
      const a = store.addText('hello world')!
      expect(a.text).toBe('hello world')
      store.addText('second entry')
      const dup = store.addText('hello world')!
      expect(dup.id).toBe(a.id)
      expect(store.list()[0]!.text).toBe('hello world')
      expect(store.list('second')).toHaveLength(1)
      store.togglePin(dup.id)
      store.clear(true)
      expect(store.list().map((e) => e.text)).toEqual(['hello world'])
      expect(store.stats()).toMatchObject({ total: 1, pinned: 1 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
