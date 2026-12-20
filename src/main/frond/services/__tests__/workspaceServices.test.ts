import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ClipboardHistoryStore } from '../../services/ClipboardHistoryService'
import { FileIndexService } from '../../services/FileIndexService'
import { mkdirSync, writeFileSync } from 'fs'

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

describe('FileIndexService', () => {
  it('索引目录并按文件名/路径搜索，越界路径拒绝', () => {
    const root = mkdtempSync(join(tmpdir(), 'leaf-index-'))
    const file = join(root, 'frond-merge-plan.md')
    try {
      mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
      writeFileSync(join(root, 'node_modules', 'x', 'ignored.js'), '')
      writeFileSync(file, '# plan')
      const svc = new FileIndexService(join(root, 'index.json'))
      const status = svc.indexRoots([root])
      expect(status.indexedCount).toBe(1)
      expect(svc.search('merge').map((h) => h.name)).toEqual(['frond-merge-plan.md'])
      expect(svc.search('fmp').length).toBe(1)
      expect(svc.hasPath(file)).toBe(true)
      expect(svc.hasPath(join(root, 'nope.txt'))).toBe(false)
      svc.clear()
      expect(svc.status().indexedCount).toBe(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})