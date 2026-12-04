import { describe, expect, it } from 'vitest'
import type { Photo } from '../../db/repos/PhotoRepository'
import {
  buildMetadataRows,
  parseCsv,
  parseMetadata,
  planMetadataImport,
  serializeMetadata,
  type MetadataRow
} from '../MetadataTransferService'

function photo(partial: Partial<Photo> & Pick<Photo, 'id' | 'fileName' | 'filePath'>): Photo {
  return {
    fileSize: 1,
    createdAt: 1,
    importedAt: 1,
    modifiedAt: 1,
    tags: [],
    isFavorite: false,
    dateSection: '2026-01-01',
    kind: 'image',
    rating: 0,
    source: 'manual',
    thumbStatus: 1,
    ...partial
  }
}

describe('MetadataTransferService', () => {
  it('CSV 引号、逗号、换行与 BOM 可往返', () => {
    const rows: MetadataRow[] = [
      {
        id: 'a',
        fileName: 'a,b.png',
        filePath: 'C:\\lib\\a,b.png',
        kind: 'image',
        folder: '参考,图',
        rating: '3',
        favorite: '1',
        description: '第一行\n第二行 "引号"',
        tags: 'tag1; tag2',
        sourceUrl: '',
        capturedAt: '2026-01-01 00:00:00',
        importedAt: '2026-01-02 00:00:00'
      }
    ]
    const text = serializeMetadata(rows, 'csv')
    expect(text.startsWith('\uFEFFid,fileName')).toBe(true)
    const parsed = parseMetadata(text, 'csv')
    expect(parsed).toEqual(rows)
  })

  it('parseCsv 处理 CRLF 与 "" 转义', () => {
    expect(parseCsv('a,b\r\n"x ""y""",2\r\n')).toEqual([
      ['a', 'b'],
      ['x "y"', '2']
    ])
  })

  it('JSON 接受 items 包装并识别中文表头别名', () => {
    const rows = parseMetadata(
      JSON.stringify({
        items: [
          {
            ID: 'p1',
            文件名: 'a.png',
            评分: 4,
            收藏: '是',
            描述: 'desc',
            标签: 'x | y'
          }
        ]
      }),
      'json'
    )
    expect(rows[0].id).toBe('p1')
    expect(rows[0].fileName).toBe('a.png')
    expect(rows[0].rating).toBe('4')
    expect(rows[0].favorite).toBe('是')
    expect(rows[0].tags).toBe('x | y')
  })

  it('匹配顺序 id → 路径 → 唯一文件名，并报告未匹配/歧义', () => {
    const photos = [
      photo({ id: 'p1', fileName: 'a.png', filePath: 'C:\\lib\\a.png' }),
      photo({ id: 'p2', fileName: 'same.png', filePath: 'C:\\lib\\x\\same.png' }),
      photo({ id: 'p3', fileName: 'same.png', filePath: 'C:\\lib\\y\\same.png' })
    ]
    const base: MetadataRow = {
      id: '',
      fileName: '',
      filePath: '',
      kind: '',
      folder: '',
      rating: '',
      favorite: '',
      description: '',
      tags: '',
      sourceUrl: '',
      capturedAt: '',
      importedAt: ''
    }
    const plan = planMetadataImport(
      [
        { ...base, id: 'p1', rating: '5' },
        { ...base, filePath: 'c:/LIB/a.png', description: 'by path' },
        { ...base, fileName: 'same.png', rating: '1' },
        { ...base, id: 'nope', fileName: 'b.png' }
      ],
      photos,
      'overwrite'
    )
    expect(plan.items.map((i) => [i.photo.id, i.matchedBy])).toEqual([['p1', 'id']])
    // 同一素材两行合并：后行 description 与前行 rating 共存
    expect(plan.items[0].patch).toMatchObject({ rating: 5, description: 'by path' })
    expect(plan.ambiguous).toHaveLength(1)
    expect(plan.unmatched).toHaveLength(1)
  })

  it('fill-empty 只补空值，overwrite 覆盖并清洗标签', () => {
    const p = photo({
      id: 'p1',
      fileName: 'a.png',
      filePath: 'C:\\lib\\a.png',
      rating: 2,
      isFavorite: true,
      description: 'old',
      tags: ['old']
    })
    const row: MetadataRow = {
      id: 'p1',
      fileName: 'a.png',
      filePath: '',
      kind: '',
      folder: '',
      rating: '5',
      favorite: '0',
      description: 'new',
      tags: ' a ; A ;b ',
      sourceUrl: '',
      capturedAt: '',
      importedAt: ''
    }
    const fill = planMetadataImport([row], [p], 'fill-empty')
    expect(fill.items).toHaveLength(0)

    const over = planMetadataImport([row], [p], 'overwrite')
    expect(over.items[0].patch).toEqual({
      rating: 5,
      isFavorite: false,
      description: 'new',
      tags: ['a', 'b']
    })
  })

  it('buildMetadataRows 把文件夹 id 映射为名称并格式化时间', () => {
    const rows = buildMetadataRows(
      [
        photo({
          id: 'p1',
          fileName: 'a.png',
          filePath: 'C:\\lib\\a.png',
          folderId: 'f1',
          takenAt: Date.UTC(2026, 0, 1, 0, 0, 0),
          rating: 3
        })
      ],
      new Map([['f1', '参考']])
    )
    expect(rows[0].folder).toBe('参考')
    expect(rows[0].capturedAt).toBe('2026-01-01 00:00:00')
  })
})
