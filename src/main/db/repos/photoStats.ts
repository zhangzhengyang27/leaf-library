import type Database from 'better-sqlite3'

export function getLibraryStatsRows(db: Database.Database): {
  total: number
  byKind: Record<string, number>
  favorites: number
  firstImportedAt: number | null
  lastImportedAt: number | null
} {
  const rows = db
    .prepare(
      `SELECT kind, COUNT(*) AS n, COALESCE(SUM(is_favorite), 0) AS fav,
              MIN(imported_at) AS first_at, MAX(imported_at) AS last_at
       FROM photo_photos WHERE deleted_at IS NULL GROUP BY kind`
    )
    .all() as Array<{
    kind: string | null
    n: number
    fav: number
    first_at: number | null
    last_at: number | null
  }>
  const byKind: Record<string, number> = {}
  let total = 0
  let favorites = 0
  let first: number | null = null
  let last: number | null = null
  for (const r of rows) {
    const k = r.kind ?? 'image'
    byKind[k] = r.n
    total += r.n
    favorites += r.fav
    if (r.first_at != null && (first === null || r.first_at < first)) first = r.first_at
    if (r.last_at != null && (last === null || r.last_at > last)) last = r.last_at
  }
  return { total, byKind, favorites, firstImportedAt: first, lastImportedAt: last }
}

export function getPhotoStatsDetail(db: Database.Database): {
  total: number
  favorites: number
  totalSize: number
  totalDuration: number
  byKind: Record<string, number>
  byFormat: Array<{ format: string; count: number }>
  bySize: Array<{ label: string; count: number }>
  importTrend: Array<{ month: string; count: number }>
  ratingDist: Array<{ rating: number; count: number }>
} {
  const base = getLibraryStatsRows(db)

  const byFormat = (
    db
      .prepare(
        `SELECT
           COALESCE(NULLIF(substr(file_name, instr(file_name, '.') + 1), file_name), '—') AS format,
           COUNT(*) AS n
         FROM photo_photos WHERE deleted_at IS NULL
         GROUP BY format ORDER BY n DESC LIMIT 12`
      )
      .all() as Array<{ format: string; n: number }>
  ).map((r) => ({ format: r.format.toLowerCase(), count: r.n }))

  const sizeRows = db
    .prepare(
      `SELECT
         CASE
           WHEN file_size < 1048576 THEN '0-1MB'
           WHEN file_size < 5242880 THEN '1-5MB'
           WHEN file_size < 20971520 THEN '5-20MB'
           WHEN file_size < 104857600 THEN '20-100MB'
           ELSE '100MB+'
         END AS bucket,
         COUNT(*) AS n
       FROM photo_photos WHERE deleted_at IS NULL
       GROUP BY bucket`
    )
    .all() as Array<{ bucket: string | null; n: number }>
  const SIZE_ORDER = ['0-1MB', '1-5MB', '5-20MB', '20-100MB', '100MB+']
  const bySize = SIZE_ORDER.map((label) => ({
    label,
    count: sizeRows.find((r) => r.bucket === label)?.n ?? 0
  }))

  const trendRows = db
    .prepare(
      `SELECT strftime('%Y-%m', imported_at / 1000, 'unixepoch') AS month, COUNT(*) AS n
       FROM photo_photos WHERE deleted_at IS NULL
       GROUP BY month`
    )
    .all() as Array<{ month: string; n: number }>
  const trendMap = new Map(trendRows.map((r) => [r.month, r.n]))
  // 补全最近 12 个月，保证连续
  const importTrend: Array<{ month: string; count: number }> = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    importTrend.push({ month: key, count: trendMap.get(key) ?? 0 })
  }

  const ratingRows = db
    .prepare(
      `SELECT rating, COUNT(*) AS n FROM photo_photos
       WHERE deleted_at IS NULL GROUP BY rating`
    )
    .all() as Array<{ rating: number; n: number }>
  const ratingMap = new Map(ratingRows.map((r) => [r.rating, r.n]))
  const ratingDist = [0, 1, 2, 3, 4, 5].map((rating) => ({
    rating,
    count: ratingMap.get(rating) ?? 0
  }))

  const sumRow = db
    .prepare(
      `SELECT COALESCE(SUM(MAX(file_size, 0)), 0) AS size, COALESCE(SUM(duration_ms), 0) AS duration
       FROM photo_photos WHERE deleted_at IS NULL`
    )
    .get() as { size: number; duration: number }

  return {
    total: base.total,
    favorites: base.favorites,
    totalSize: sumRow.size,
    totalDuration: sumRow.duration,
    byKind: base.byKind,
    byFormat,
    bySize,
    importTrend,
    ratingDist
  }
}
