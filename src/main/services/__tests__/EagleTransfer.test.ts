/**
 * M-01 / M-02：Eagle 库解析、导入映射、eaglepack 打包往返。
 * 用临时目录 + :memory: 库，不碰 Electron/真实库。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from '../../db/__tests__/testDb'
import { PhotoRepository } from '../../db/repos/PhotoRepository'
import { PhotoFolderRepository } from '../../db/repos/PhotoFolderRepository'
import { PhotoAnnotationRepository } from '../../db/repos/PhotoAnnotationRepository'
import {
  exportEaglePack,
  flattenEagleFolders,
  importEagleLibrary,
  readEagleLibrary,
  readEaglePack,
  type EagleImportDeps
} from '../EagleTransfer'

function writeLibrary(root: string, count: number): void {
  mkdirSync(join(root, 'images'), { recursive: true })
  writeFileSync(
    join(root, 'metadata.json'),
    JSON.stringify({
      folders: [
        {
          id: 'f-root',
          name: '参考',
          children: [{ id: 'f-child', name: '人物', children: [] }]
        }
      ],
      tags: ['人像', '冷色']
    })
  )
  for (let i = 0; i < count; i++) {
    const id = `item-${i}`
    const info = join(root, 'images', `${id}.info`)
    mkdirSync(info, { recursive: true })
    writeFileSync(join(info, `图 ${i}.png`), Buffer.from(`fake-png-${i}`))
    writeFileSync(
      join(info, 'metadata.json'),
      JSON.stringify({
        id,
        name: `图 ${i}`,
        ext: 'png',
        width: 800,
        height: 600,
        btime: 1700000000000 + i,
        mtime: 1700000000000 + i,
        tags: i % 2 ? ['人像'] : ['人像', '冷色'],
        folders: [i % 2 ? 'f-child' : 'f-root'],
        star: i % 6,
        url: `https://example.com/${i}`,
        description: `描述 ${i}`,
        leafAnnotations: [{ body: `标注 ${i}`, rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }]
      })
    )
  }
}

function deps(db: Database.Database, created: { folders: number }): EagleImportDeps {
  const photos = new PhotoRepository(db)
  const folders = new PhotoFolderRepository(db)
  const annotations = new PhotoAnnotationRepository(db)
  return {
    findFolder: (parent, name) => folders.findByName(name, parent),
    createFolder: (parent, name) => {
      created.folders += 1
      return folders.create(name, parent).id
    },
    addPhoto: (filePath, meta) => {
      const before = photos.getPhotoByPath(filePath)
      return { photo: photos.addPhoto(filePath, meta), isNew: !before }
    },
    setTags: (id, tags) => {
      photos.setTags(id, tags)
    },
    setRating: (id, rating) => {
      photos.setRating(id, rating)
    },
    assignFolder: (id, photoId) => {
      folders.assignPhotos(id, [photoId])
    },
    addAnnotation: (photoId, ann) => {
      const input: Record<string, unknown> = { body: ann.body }
      if (ann.rect) Object.assign(input, ann.rect)
      if (ann.atMs !== undefined) input.atMs = ann.atMs
      annotations.create(photoId, input)
    }
  }
}

describe('Eagle 互操作', () => {
  let dir: string
  let db: Database.Database

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'leaf-eagle-test-'))
    db = createTestDb()
  })
  afterEach(() => {
    closeTestDb(db)
    rmSync(dir, { recursive: true, force: true })
  })

  it('解析嵌套文件夹与素材元数据，缺原图进 invalid 不阻断', async () => {
    writeLibrary(dir, 3)
    const broken = join(dir, 'images', 'broken.info')
    mkdirSync(broken, { recursive: true })
    writeFileSync(
      join(broken, 'metadata.json'),
      JSON.stringify({ id: 'broken', name: 'x', ext: 'png' })
    )
    const lib = await readEagleLibrary(dir)
    expect(lib.folders.map((f) => f.name)).toEqual(['参考', '人物'])
    expect(lib.folders.find((f) => f.name === '人物')?.parentId).toBe('f-root')
    expect(lib.items).toHaveLength(3)
    expect(lib.items[0]!.annotation).toBeUndefined()
    expect(lib.items[0]!.annotations?.[0]?.rect).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })
    expect(lib.invalid).toHaveLength(1)
  })

  it('metadata 的 name/ext 带 ../ 不能逃出 .info 目录（路径穿越进 invalid）', async () => {
    const root = join(dir, 'evil-lib')
    mkdirSync(join(root, 'images', 'evil.info'), { recursive: true })
    writeFileSync(join(root, 'metadata.json'), JSON.stringify({ folders: [], tags: [] }))
    // 目录外放一个诱饵文件：旧实现会解析 ../escape.png 并把它当素材导入
    writeFileSync(join(root, 'images', 'escape.png'), Buffer.from('decoy'))
    writeFileSync(
      join(root, 'images', 'evil.info', 'metadata.json'),
      JSON.stringify({ id: 'evil', name: '../escape', ext: 'png', folders: [] })
    )
    const lib = await readEagleLibrary(root)
    expect(lib.items).toHaveLength(0)
    expect(lib.invalid.some((x) => x.path.includes('evil'))).toBe(true)
  })

  it('扁平 parent 指针也能还原层级', () => {
    const flat = flattenEagleFolders([
      { id: 'a', name: 'A', parent: 'b' },
      { id: 'b', name: 'B' }
    ])
    expect(flat.find((f) => f.id === 'a')?.parentId).toBe('b')
  })

  it('导入建文件夹、标签、评分、标注；重复导入 skip 不重复计数', async () => {
    writeLibrary(dir, 5)
    const lib = await readEagleLibrary(dir)
    const created = { folders: 0 }
    const stats = await importEagleLibrary(lib, deps(db, created))
    expect(stats.imported).toBe(5)
    expect(stats.foldersCreated).toBe(2)
    expect(stats.annotations).toBe(5)
    const photos = new PhotoRepository(db).getAll()
    expect(photos).toHaveLength(5)
    expect(photos[0]!.rating).toBeGreaterThanOrEqual(0)
    expect(new PhotoFolderRepository(db).list()).toHaveLength(2)
    expect(new PhotoAnnotationRepository(db).listByPhotoId(photos[0]!.id)).toHaveLength(1)

    const again = await importEagleLibrary(lib, deps(db, { folders: 0 }))
    expect(again.imported).toBe(0)
    expect(again.skipped).toBe(5)
    expect(new PhotoRepository(db).getAll()).toHaveLength(5)
  })

  it('eaglepack 导出后可重新读出，元数据与文件夹保留', async () => {
    writeLibrary(dir, 4)
    const lib = await readEagleLibrary(dir)
    const first = createTestDb()
    try {
      await importEagleLibrary(lib, deps(first, { folders: 0 }))
      const photos = new PhotoRepository(first).getAll().map((p) => {
        const anns = new PhotoAnnotationRepository(first).listByPhotoId(p.id)
        return anns.length ? ({ ...p, annotations: anns } as never) : p
      })
      const folders = new PhotoFolderRepository(first).list()
      const out = join(dir, 'roundtrip.eaglepack')
      const stats = await exportEaglePack(photos, folders, { outPath: out, includeOriginals: true })
      expect(stats.photos).toBe(4)
      const reread = await readEaglePack(out)
      try {
        expect(reread.items).toHaveLength(4)
        expect(reread.folders).toHaveLength(2)
        expect(reread.tags).toEqual(expect.arrayContaining(['人像', '冷色']))
        const withAnn = reread.items.find((i) => i.annotations?.length)
        expect(withAnn?.annotations?.[0]?.body).toBeTruthy()
      } finally {
        await reread.cleanup?.()
      }
    } finally {
      closeTestDb(first)
    }
  })

  it('1000 条库导入：数量、文件夹归属与标签不丢', async () => {
    writeLibrary(dir, 1000)
    const lib = await readEagleLibrary(dir)
    const stats = await importEagleLibrary(lib, deps(db, { folders: 0 }))
    expect(stats.imported).toBe(1000)
    expect(stats.missing).toBe(0)
    expect(new PhotoRepository(db).getAll()).toHaveLength(1000)
    const folders = new PhotoFolderRepository(db).list()
    expect(folders).toHaveLength(2)
    expect(folders.reduce((n, f) => n + f.photoCount, 0)).toBe(1000)
    expect(new PhotoRepository(db).getAllTags()).toEqual(expect.arrayContaining(['人像', '冷色']))
  }, 30000)

  it('includeOriginals=false 只出清单，不写原图', async () => {
    writeLibrary(dir, 2)
    const lib = await readEagleLibrary(dir)
    await importEagleLibrary(lib, deps(db, { folders: 0 }))
    const out = join(dir, 'meta-only.eaglepack')
    const stats = await exportEaglePack(new PhotoRepository(db).getAll(), [], {
      outPath: out,
      includeOriginals: false
    })
    expect(stats.photos).toBe(2)
    const reread = await readEaglePack(out)
    try {
      expect(reread.items).toHaveLength(0) // 没有原图 → 全部进 invalid
      expect(reread.invalid).toHaveLength(2)
    } finally {
      await reread.cleanup?.()
    }
  })
})
