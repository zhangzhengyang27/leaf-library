import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ClipboardHistoryStore, MAX_CLIPBOARD_IMAGE_BYTES } from '../ClipboardHistoryService'

function makeStore(dir: string, maxItems = 5): ClipboardHistoryStore {
  return new ClipboardHistoryStore({
    dir,
    maxItems,
    encrypt: (t) => 'enc:' + Buffer.from(t, 'utf8').toString('base64'),
    decrypt: (c) => Buffer.from(c.slice(4), 'base64').toString('utf8')
  })
}

describe('ClipboardHistoryStore 增强能力', () => {
  it('图片条目落盘、哈希去重、OCR 回填可搜索、删除清理文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-clip-img-'))
    try {
      const store = makeStore(dir)
      const png = Buffer.from([137, 80, 78, 71, 1, 2, 3, 4])
      const first = store.addImage(png, { width: 800, height: 600 })!
      expect(first.kind).toBe('image')
      expect(first.ocrStatus).toBe('pending')
      expect(first.width).toBe(800)
      expect(first.filePath && existsSync(first.filePath)).toBe(true)

      const again = store.addImage(png, { width: 800, height: 600 })!
      expect(again.id).toBe(first.id)
      expect(store.list()).toHaveLength(1)

      store.setOcr(first.id, 'done', '发票编号 A-1024')
      const updated = store.get(first.id)!
      expect(updated.ocrStatus).toBe('done')
      expect(updated.ocrText).toBe('发票编号 A-1024')
      expect(store.list('发票').map((e) => e.id)).toEqual([first.id])
      expect(store.stats()).toMatchObject({ total: 1, images: 1, ocrDone: 1 })
      expect(store.pendingOcr()).toHaveLength(0)

      // 重复复制同一张图不重置 OCR 结果
      const againAfterOcr = store.addImage(png)!
      expect(againAfterOcr.ocrStatus).toBe('done')
      expect(againAfterOcr.ocrText).toBe('发票编号 A-1024')

      const imagePath = first.filePath!
      expect(store.remove(first.id)).toBe(true)
      expect(existsSync(imagePath)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('富文本 flavor 加密落盘且往返一致', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-clip-rich-'))
    try {
      const store = makeStore(dir)
      const entry = store.addText('hello rich', {
        html: '<b>hello rich</b>',
        rtf: '{\\rtf1 hello rich}'
      })!
      expect(entry.html).toBe('<b>hello rich</b>')
      expect(entry.rtf).toBe('{\\rtf1 hello rich}')
      const raw = readFileSync(join(dir, 'index.json'), 'utf8')
      expect(raw).not.toContain('<b>hello rich</b>')
      const reloaded = makeStore(dir).get(entry.id)!
      expect(reloaded.html).toBe('<b>hello rich</b>')
      expect(reloaded.rtf).toBe('{\\rtf1 hello rich}')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('容量淘汰清理图片文件；非法/超大图片拒收；兼容 v1 纯文本索引', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leaf-clip-evict-'))
    try {
      const store = makeStore(dir, 2)
      const imgA = store.addImage(Buffer.from([1, 2, 3]), { width: 10, height: 10 })!
      const imgB = store.addImage(Buffer.from([4, 5, 6]), { width: 10, height: 10 })!
      expect(existsSync(imgA.filePath!)).toBe(true)
      store.addText('third')
      expect(store.get(imgA.id)).toBeNull()
      expect(existsSync(imgA.filePath!)).toBe(false)
      expect(store.get(imgB.id)).not.toBeNull()

      expect(store.addImage(Buffer.alloc(0))).toBeNull()
      expect(store.addImage(Buffer.alloc(MAX_CLIPBOARD_IMAGE_BYTES + 1))).toBeNull()

      // v1：没有 kind 字段的旧条目按文本读取
      const cipher = 'enc:' + Buffer.from('legacy text', 'utf8').toString('base64')
      writeFileSync(
        join(dir, 'index.json'),
        JSON.stringify({
          version: 1,
          entries: [{ id: 'old1', cipher, createdAt: 1, charCount: 11, pinned: false }]
        }),
        'utf8'
      )
      const legacy = makeStore(dir).get('old1')!
      expect(legacy.kind).toBe('text')
      expect(legacy.text).toBe('legacy text')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
