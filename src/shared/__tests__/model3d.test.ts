import { describe, expect, it } from 'vitest'
import {
  MAX_MODEL_PREVIEW_BYTES,
  formatModelStats,
  isModel3DPreviewFile,
  model3DExtOf,
  model3DFormatLabel,
  model3DExternalResourceNote
} from '../model3d'

describe('model3d shared helpers', () => {
  it('识别内置 3D 预览扩展名（大小写无关、带路径）', () => {
    expect(model3DExtOf('C:\\assets\\Robot.GLB')).toBe('glb')
    expect(model3DExtOf('scene.gltf')).toBe('gltf')
    expect(model3DExtOf('mesh.stl')).toBe('stl')
    expect(model3DExtOf('part.3mf')).toBe('3mf')
    expect(model3DExtOf('legacy.3DS')).toBe('3ds')
    expect(isModel3DPreviewFile('chair.obj')).toBe(true)
    expect(isModel3DPreviewFile('floor.ply')).toBe(true)
  })

  it('排除非白名单或伪扩展名', () => {
    expect(model3DExtOf('brace.step')).toBeNull()
    expect(model3DExtOf('scan.dwg')).toBeNull()
    expect(model3DExtOf('readme')).toBeNull()
    expect(model3DExtOf('.glb')).toBeNull()
    expect(isModel3DPreviewFile('notes.md')).toBe(false)
  })

  it('返回格式展示名，未知扩展回退大写', () => {
    expect(model3DFormatLabel('glb')).toBe('glTF Binary')
    expect(model3DFormatLabel('3MF')).toBe('3D Manufacturing (3MF)')
    expect(model3DFormatLabel('xyz')).toBe('XYZ')
  })

  it('格式化网格统计并保留上限与 gltf 资源提示', () => {
    expect(formatModelStats({ meshes: 3, vertices: 12345, triangles: 23456 })).toBe(
      '3 网格 · 12.3k 顶点 · 23.5k 三角面'
    )
    expect(formatModelStats({ meshes: 1, vertices: 2_500_000, triangles: 1_000_000 })).toBe(
      '1 网格 · 2.50M 顶点 · 1.00M 三角面'
    )
    expect(MAX_MODEL_PREVIEW_BYTES).toBe(200 * 1024 * 1024)
    expect(model3DExternalResourceNote('gltf')).toContain('.glb')
    expect(model3DExternalResourceNote('glb')).toBe('')
  })
})
