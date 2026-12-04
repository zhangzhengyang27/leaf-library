// @vitest-environment node
import { describe, expect, it, afterEach } from 'vitest'
import type Database from 'better-sqlite3'
import { createTestDb, closeTestDb } from './testDb'

describe('migration 029 · thumb_error', () => {
  let db: Database.Database
  afterEach(() => closeTestDb(db))

  it('photo_photos 有 thumb_error 列，默认 NULL', () => {
    db = createTestDb()
    const cols = db.prepare(`PRAGMA table_info(photo_photos)`).all() as Array<{
      name: string
      dflt_value: string | null
    }>
    const col = cols.find((c) => c.name === 'thumb_error')
    expect(col).toBeTruthy()
    expect(col?.dflt_value).toBeNull()
  })
})
