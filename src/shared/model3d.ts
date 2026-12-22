/**
 * 3D 模型内置预览的格式白名单与展示辅助（渲染层与单测共享，纯函数）。
 *
 * 仅覆盖 three.js 官方加载器可直接解析、且不依赖重型 CAD 内核的交换格式；
 * STEP/IGES/DWG/DXF/IFC/SKP 等仍需系统应用或外部 CAD 内核，不在内置预览范围。
 */
export const MODEL_3D_PREVIEW_EXTENSIONS = [
  'glb',
  'gltf',
  'obj',
  'stl',
  'ply',
  '3mf',
  '3ds'
] as const

export type Model3DPreviewExt = (typeof MODEL_3D_PREVIEW_EXTENSIONS)[number]

/** 单个模型读取上限（防超大模型把渲染进程内存拉满） */
export const MAX_MODEL_PREVIEW_BYTES = 200 * 1024 * 1024

const FORMAT_LABELS: Record<Model3DPreviewExt, string> = {
  glb: 'glTF Binary',
  gltf: 'glTF',
  obj: 'Wavefront OBJ',
  stl: 'STL',
  ply: 'Polygon File (PLY)',
  '3mf': '3D Manufacturing (3MF)',
  '3ds': '3D Studio (3DS)'
}

export function model3DExtOf(fileName: string): Model3DPreviewExt | null {
  const base = fileName.replace(/^.*[\\/]/, '').toLowerCase()
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = base.slice(dot + 1)
  return (MODEL_3D_PREVIEW_EXTENSIONS as readonly string[]).includes(ext)
    ? (ext as Model3DPreviewExt)
    : null
}

export function isModel3DPreviewFile(fileName: string): boolean {
  return model3DExtOf(fileName) !== null
}

export function model3DFormatLabel(ext: string): string {
  const e = ext.toLowerCase() as Model3DPreviewExt
  return FORMAT_LABELS[e] ?? ext.toUpperCase()
}

export function formatModelStats(stats: {
  meshes: number
  vertices: number
  triangles: number
}): string {
  const fmt = (n: number): string =>
    n >= 1_000_000
      ? `${(n / 1_000_000).toFixed(2)}M`
      : n >= 10_000
        ? `${(n / 1000).toFixed(1)}k`
        : String(Math.round(n))
  return `${stats.meshes} 网格 · ${fmt(stats.vertices)} 顶点 · ${fmt(stats.triangles)} 三角面`
}

export function model3DExternalResourceNote(ext: string): string {
  if (ext === 'gltf') return '外部 .bin / 贴图不会加载；单文件请用 .glb 或内嵌 data URI。'
  return ''
}
