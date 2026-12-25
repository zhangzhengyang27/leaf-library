import type Database from 'better-sqlite3'
import type { Migration } from '.'

/**
 * 035: 视频镜头/关键帧（D-15）。
 *
 * 一行一个镜头：start/end 毫秒、序号、缩略图相对路径。镜头由 ffmpeg
 * scene 检测生成，重跑同一条素材先清后写；缩略图落 thumbs/video-shots/<photoId>/。
 * 不加外键：删除清理在 PhotoRepository.deleteByIds 里与其它关联表同一段事务。
 */
export const m035_video_shots: Migration = {
  version: 35,
  name: 'video_shots',
  up(db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS photo_video_shots (
        photo_id   TEXT    NOT NULL,
        idx        INTEGER NOT NULL,
        start_ms   INTEGER NOT NULL,
        end_ms     INTEGER NOT NULL,
        thumb_path TEXT,
        PRIMARY KEY (photo_id, idx)
      );
      CREATE INDEX IF NOT EXISTS idx_photo_video_shots_photo
        ON photo_video_shots(photo_id);
    `)
  }
}
