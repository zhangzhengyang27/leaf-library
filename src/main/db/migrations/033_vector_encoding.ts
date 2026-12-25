import type Database from 'better-sqlite3'
import type { Migration } from '.'

/**
 * 033（H-05）：向量编码标记。
 *
 * 021 建的 photo_vectors.vec 是 Float32（512 维 = 2KB/条）。H-05 起新写入改用
 * Float16（1KB/条），旧行保持 f32 由 encoding 列区分；读取端按列解码，
 * 因此不需要一次性重写全库，也不会把旧向量读成噪声。
 */
export const m033_vector_encoding: Migration = {
  version: 33,
  name: 'vector_encoding',
  up(db: Database.Database) {
    db.exec(
      `ALTER TABLE photo_vectors ADD COLUMN encoding TEXT NOT NULL DEFAULT 'f32'`
    )
  }
}
