import type Database from 'better-sqlite3'
import type { Migration } from '.'

/**
 * 032（D-03）：2 字检索 bigram 索引。
 *
 * 014/018 的 trigram FTS 最短匹配 3 字符，1–2 字中文只能 LIKE '%x%' 全表扫。
 * 这里把文件名/描述/OCR/文档正文拆成相邻两字 token 存进普通内容表
 * `photo_bigram_content`，上面再挂 unicode61 FTS；2 字查询命中一个 bigram token
 * 即可走索引，同时保留标签名 LIKE 并联。
 *
 * 内容表与 FTS 分开是为了避开 contentless FTS 的 delete 限制：
 * - photo_photos 触发器按 rowid 维护 photo_bigram_content；
 * - photo_bigram_content 触发器再同步 FTS（external content，content_rowid=rowid）。
 * 两跳都在 SQLite 内完成，任何写入路径（导入/OCR/改名/软删）都不会漏。
 */
export const m032_search_bigram: Migration = {
  version: 32,
  name: 'search_bigram',
  up(db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS photo_bigram_content (
        rowid INTEGER PRIMARY KEY,
        text TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS photo_bigram_fts USING fts5(
        text,
        content='photo_bigram_content',
        content_rowid='rowid',
        tokenize='unicode61'
      );

      CREATE TRIGGER IF NOT EXISTS photo_bigram_content_ai AFTER INSERT ON photo_bigram_content BEGIN
        INSERT INTO photo_bigram_fts(rowid, text) VALUES (new.rowid, new.text);
      END;

      CREATE TRIGGER IF NOT EXISTS photo_bigram_content_ad AFTER DELETE ON photo_bigram_content BEGIN
        INSERT INTO photo_bigram_fts(photo_bigram_fts, rowid, text)
        VALUES ('delete', old.rowid, old.text);
      END;

      CREATE TRIGGER IF NOT EXISTS photo_bigram_content_au AFTER UPDATE OF text ON photo_bigram_content BEGIN
        INSERT INTO photo_bigram_fts(photo_bigram_fts, rowid, text)
        VALUES ('delete', old.rowid, old.text);
        INSERT INTO photo_bigram_fts(rowid, text) VALUES (new.rowid, new.text);
      END;

      CREATE TRIGGER IF NOT EXISTS photo_bigram_photo_ai AFTER INSERT ON photo_photos BEGIN
        INSERT INTO photo_bigram_content(rowid, text)
        VALUES (new.rowid, leaf_bigram(new.file_name, new.description, new.ocr_text, new.doc_text));
      END;

      CREATE TRIGGER IF NOT EXISTS photo_bigram_photo_ad AFTER DELETE ON photo_photos BEGIN
        DELETE FROM photo_bigram_content WHERE rowid = old.rowid;
      END;

      CREATE TRIGGER IF NOT EXISTS photo_bigram_photo_au
      AFTER UPDATE OF file_name, description, ocr_text, doc_text ON photo_photos BEGIN
        UPDATE photo_bigram_content
        SET text = leaf_bigram(new.file_name, new.description, new.ocr_text, new.doc_text)
        WHERE rowid = new.rowid;
        INSERT INTO photo_bigram_content(rowid, text)
        SELECT new.rowid, leaf_bigram(new.file_name, new.description, new.ocr_text, new.doc_text)
        WHERE NOT EXISTS (SELECT 1 FROM photo_bigram_content WHERE rowid = new.rowid);
      END;

      INSERT INTO photo_bigram_content(rowid, text)
      SELECT rowid, leaf_bigram(file_name, description, ocr_text, doc_text)
      FROM photo_photos
      WHERE rowid NOT IN (SELECT rowid FROM photo_bigram_content);

      INSERT INTO photo_bigram_fts(photo_bigram_fts) VALUES('rebuild');
    `)
  }
}
