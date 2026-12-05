/**
 * M-03 / M-05：XMP sidecar 写出（Lightroom / Capture One 交接）。
 *
 * 只写不读：交付包导出时在原图旁写同名 `.xmp`，保留评分、关键词、描述与拍摄时间。
 * 不引入 XML 依赖，字段量固定且全部经过 XML 转义。
 */
import { writeFileSync } from 'fs'
import { basename, extname } from 'path'

export interface XmpPhotoInput {
  fileName: string
  rating?: number
  tags?: string[]
  description?: string
  takenAt?: number
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** 同名 sidecar 路径：`a.jpg` → `a.xmp`；无扩展名则追加 `.xmp` */
export function xmpSidecarPath(mediaPath: string): string {
  const ext = extname(mediaPath)
  const base = ext ? mediaPath.slice(0, -ext.length) : mediaPath
  return `${base}.xmp`
}

export function buildXmpSidecar(photo: XmpPhotoInput): string {
  const rating = Math.min(Math.max(Math.round(photo.rating ?? 0), 0), 5)
  const tags = (photo.tags ?? []).map((t) => t.trim()).filter(Boolean)
  const description = photo.description?.trim() ?? ''
  const title = basename(photo.fileName, extname(photo.fileName))
  const created =
    photo.takenAt && Number.isFinite(photo.takenAt)
      ? new Date(photo.takenAt).toISOString()
      : undefined

  const subject =
    tags.length > 0
      ? `
   <dc:subject>
    <rdf:Bag>
${tags.map((t) => `     <rdf:li>${escapeXml(t)}</rdf:li>`).join('\n')}
    </rdf:Bag>
   </dc:subject>`
      : ''

  const descriptionXml = description
    ? `
   <dc:description>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${escapeXml(description)}</rdf:li>
    </rdf:Alt>
   </dc:description>`
    : ''

  const createdXml = created ? `\n   <photoshop:DateCreated>${created}</photoshop:DateCreated>` : ''

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/">
   <dc:title>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li>
    </rdf:Alt>
   </dc:title>${descriptionXml}${subject}
   <xmp:Rating>${rating}</xmp:Rating>${createdXml}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`
}

export function writeXmpSidecar(mediaPath: string, photo: XmpPhotoInput): string {
  const sidecar = xmpSidecarPath(mediaPath)
  // 交付包布局可能是子目录，sidecar 必须与导出图同目录
  writeFileSync(sidecar, buildXmpSidecar(photo), 'utf-8')
  return sidecar
}
