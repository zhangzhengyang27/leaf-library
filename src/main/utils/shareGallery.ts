/**
 * M-08：静态分享画廊。无脚本、无外链，双击 index.html 即可看；图片用相对路径，
 * 整个目录可以压缩发给客户。密码/过期/评论需要服务端，不在这一版。
 */
export interface GalleryItem {
  src: string
  title: string
  description?: string
  tags?: string[]
}

function esc(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildShareGalleryHtml(
  items: GalleryItem[],
  opts?: { title?: string; generatedAt?: string }
): string {
  const title = esc(opts?.title ?? 'Leaf 分享')
  const generated = esc(opts?.generatedAt ?? new Date().toISOString().slice(0, 10))
  const cards = items
    .map((it) => {
      const tags = (it.tags ?? []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')
      const desc = it.description ? `<p class="desc">${esc(it.description)}</p>` : ''
      return `<figure class="card">
  <a href="${esc(it.src)}" target="_blank" rel="noopener"><img src="${esc(it.src)}" alt="${esc(it.title)}" loading="lazy"></a>
  <figcaption><h2>${esc(it.title)}</h2>${desc}${tags ? `<div class="tags">${tags}</div>` : ''}</figcaption>
</figure>`
    })
    .join('\n')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;padding:32px 20px;font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f6f4;color:#1d1d1f}
header{max-width:1200px;margin:0 auto 24px}
h1{margin:0 0 4px;font-size:22px}
.meta{color:#6b6b70;font-size:12px}
.grid{max-width:1200px;margin:0 auto;display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.card{margin:0;background:#fff;border:1px solid #e5e5e0;border-radius:10px;overflow:hidden}
.card img{display:block;width:100%;height:220px;object-fit:cover;background:#eee}
figcaption{padding:10px 12px 12px}
h2{margin:0;font-size:13px;font-weight:600;word-break:break-all}
.desc{margin:4px 0 0;font-size:12px;color:#555}
.tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.tag{padding:1px 6px;border-radius:999px;background:#eef2ee;color:#3d5a40;font-size:10px}
footer{max-width:1200px;margin:28px auto 0;color:#8a8a8e;font-size:11px}
@media(prefers-color-scheme:dark){body{background:#17171a;color:#eee}.card{background:#222226;border-color:#333}.desc{color:#b9b9be}.tag{background:#2d3a2f;color:#b7d3ba}.meta,footer{color:#8f8f96}}
</style>
</head>
<body>
<header><h1>${title}</h1><div class="meta">${items.length} 项 · 生成于 ${generated}</div></header>
<main class="grid">
${cards}
</main>
<footer>由 Leaf 导出。图片为相对路径，请保持 index.html 与图片在同一目录。</footer>
</body>
</html>
`
}
