import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  buildSnapshot,
  describeSnapshot,
  estimateSnapshot,
  readSnapshotManifest,
  restoreSnapshot,
  verifySnapshot
} from '../librarySnapshot'

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'leaf-snapshot-test-'))
}

function seed(root: string): { db: string; dirs: Array<{ name: string; path: string }> } {
  const db = join(root, 'leaf.db')
  writeFileSync(db, 'sqlite-main')
  const images = join(root, 'images')
  mkdirSync(join(images, '2601'), { recursive: true })
  writeFileSync(join(images, '2601', 'a.png'), 'image-a')
  const thumbs = join(root, 'thumbs')
  mkdirSync(thumbs, { recursive: true })
  writeFileSync(join(thumbs, 'a.jpg'), 'thumb-a')
  return {
    db,
    dirs: [
      { name: 'images', path: images },
      { name: 'thumbs', path: thumbs }
    ]
  }
}

describe('I-04 库快照', () => {
  it('估算包含 DB + 目录文件数', () => {
    const root = tempRoot()
    const { db, dirs } = seed(root)
    const estimate = estimateSnapshot(db, dirs)
    expect(estimate.files).toBe(3)
    expect(estimate.bytes).toBeGreaterThan(0)
    expect(estimate.dirs.map((d) => d.name)).toEqual(['images', 'thumbs'])
    rmSync(root, { recursive: true, force: true })
  })

  it('创建快照后可读、校验通过，且不含半成品', async () => {
    const root = tempRoot()
    const out = tempRoot()
    const { db, dirs } = seed(root)
    const result = await buildSnapshot({
      dbPath: db,
      dirs,
      parentDir: out,
      appVersion: '1.1.0',
      now: new Date('2026-12-05T02:03:04Z')
    })
    expect(result.dir).toContain('leaf-snapshot-20261205-020304')
    expect(existsSync(join(result.dir, 'db', 'leaf.db'))).toBe(true)
    expect(readFileSync(join(result.dir, 'library', 'images', '2601', 'a.png'), 'utf8')).toBe(
      'image-a'
    )
    const manifest = await verifySnapshot(result.dir)
    expect(manifest.totals.files).toBe(3)
    expect(describeSnapshot(manifest)).toContain('images / thumbs')
    rmSync(root, { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
  })

  it('篡改数据库后 verify 拒绝', async () => {
    const root = tempRoot()
    const out = tempRoot()
    const { db, dirs } = seed(root)
    const result = await buildSnapshot({
      dbPath: db,
      dirs,
      parentDir: out,
      appVersion: '1.1.0'
    })
    writeFileSync(join(result.dir, 'db', 'leaf.db'), 'tampered')
    await expect(verifySnapshot(result.dir)).rejects.toThrow('SHA256')
    rmSync(root, { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
  })

  it('恢复时覆盖 DB/目录，并把旧内容改名为 pre-restore 保留', async () => {
    const root = tempRoot()
    const out = tempRoot()
    const { db, dirs } = seed(root)
    const result = await buildSnapshot({
      dbPath: db,
      dirs,
      parentDir: out,
      appVersion: '1.1.0'
    })

    // 模拟当前库已被改坏
    const dest = tempRoot()
    writeFileSync(join(dest, 'leaf.db'), 'broken-db')
    const destImages = join(dest, 'images')
    mkdirSync(destImages, { recursive: true })
    writeFileSync(join(destImages, 'old.png'), 'old')

    const restore = await restoreSnapshot({
      snapshotDir: result.dir,
      destRoot: dest,
      dbTargetPath: join(dest, 'leaf.db'),
      suffix: 'test'
    })
    expect(readFileSync(join(dest, 'leaf.db'), 'utf8')).toBe('sqlite-main')
    expect(readFileSync(join(destImages, '2601', 'a.png'), 'utf8')).toBe('image-a')
    expect(existsSync(join(dest, 'images.pre-restore-test', 'old.png'))).toBe(true)
    expect(existsSync(join(dest, 'leaf.db.pre-restore-test'))).toBe(true)
    expect(restore.backups.length).toBe(2)
    expect(restore.restoredDirs).toEqual(['images', 'thumbs'])

    rmSync(root, { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
    rmSync(dest, { recursive: true, force: true })
  })

  it('清单里的 ../ 路径被拒绝', async () => {
    const root = tempRoot()
    const { db, dirs } = seed(root)
    const out = tempRoot()
    const result = await buildSnapshot({ dbPath: db, dirs, parentDir: out, appVersion: '1.1.0' })
    const manifest = readSnapshotManifest(result.dir)
    manifest.db.relPath = '../leaf.db'
    writeFileSync(join(result.dir, 'snapshot.json'), JSON.stringify(manifest))
    expect(() => readSnapshotManifest(result.dir)).toThrow('越界')
    rmSync(root, { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
  })
})
