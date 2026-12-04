/**
 * F17 库目录移动修复计划单测。
 *
 * 路径一律用 path.join 生成：planLibraryMoveRepair 走的是平台原生 path，
 * 写死 POSIX 路径在 Windows 上会得到反斜杠结果而误红。
 */
import { describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { planLibraryMoveRepair } from '../libraryMoveRepair'

const ALL_EXIST = (): boolean => true
const NONE_EXIST = (): boolean => false

describe('planLibraryMoveRepair', () => {
  const oldRoot = join(tmpdir(), 'leaf-old-library')
  const newRoot = join(tmpdir(), 'leaf-new-library')

  it('库内素材按相对路径映射到新根', () => {
    const missing = [
      { id: 'a', filePath: join(oldRoot, 'images', '2609', 'x.png') },
      { id: 'b', filePath: join(oldRoot, 'clips', '1_img.jpg') }
    ]
    const plan = planLibraryMoveRepair(missing, oldRoot, newRoot, ALL_EXIST)
    expect(plan).toEqual([
      { id: 'a', newPath: join(newRoot, 'images', '2609', 'x.png') },
      { id: 'b', newPath: join(newRoot, 'clips', '1_img.jpg') }
    ])
  })

  it('新根下不存在的候选被过滤', () => {
    const missing = [{ id: 'a', filePath: join(oldRoot, 'images', 'x.png') }]
    expect(planLibraryMoveRepair(missing, oldRoot, newRoot, NONE_EXIST)).toEqual([])
  })

  it('旧根之外的路径（越界 ../）跳过', () => {
    const missing = [
      { id: 'a', filePath: join(tmpdir(), 'leaf-elsewhere', 'y.png') },
      { id: 'b', filePath: join(oldRoot, 'images', 'z.png') }
    ]
    const plan = planLibraryMoveRepair(missing, oldRoot, newRoot, ALL_EXIST)
    expect(plan).toHaveLength(1)
    expect(plan[0].id).toBe('b')
  })

  it('库内已有正确路径的（新根=旧根且相同路径）不去重入', () => {
    const same = join(tmpdir(), 'leaf-same-root')
    const missing = [{ id: 'a', filePath: join(same, 'images', 'x.png') }]
    // candidate === filePath 时跳过（无意义换绑）
    expect(planLibraryMoveRepair(missing, same + sep, same, ALL_EXIST)).toEqual([])
  })

  it('旧根尾斜杠归一化', () => {
    const old = join(tmpdir(), 'leaf-old')
    const next = join(tmpdir(), 'leaf-new')
    const missing = [{ id: 'a', filePath: join(old, 'images', 'x.png') }]
    const plan = planLibraryMoveRepair(missing, old + sep, next, ALL_EXIST)
    expect(plan).toEqual([{ id: 'a', newPath: join(next, 'images', 'x.png') }])
  })
})
