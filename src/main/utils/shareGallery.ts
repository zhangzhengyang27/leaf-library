/**
 * M-08：静态分享画廊。双击 index.html 即可看；图片用相对路径，整个目录可以压缩发给客户。
 *
 * 密码 / 有效期 / 水印都是**本页展示限制**，不是加密：图片文件本身仍是明文，
 * 拿到目录的人可以绕过 index.html 直接打开图片。需要真访问控制时走服务端。
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto'

export interface GalleryItem {
  src: string
  title: string
  description?: string
  tags?: string[]
}

export interface GalleryShareOptions {
  /** 可选访问密码；只在页面里存 PBKDF2 派生值，不存明文 */
  password?: string
  /** 过期时间（毫秒时间戳）；到点后页面显示过期，不再展示图片 */
  expiresAt?: number
  /** 图片上的斜向水印文案 */
  watermark?: string
}

export interface GalleryOptions extends GalleryShareOptions {
  title?: string
  generatedAt?: string
}

function esc(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function hex(bytes: Buffer): string {
  return bytes.toString('hex')
}

function passwordConfig(password: string): { salt: string; hash: string; iterations: number } {
  const salt = randomBytes(16)
  const iterations = 120_000
  const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256')
  return { salt: hex(salt), hash: hex(hash), iterations }
}

function fmtExpiry(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10)
}

export function buildShareGalleryHtml(items: GalleryItem[], opts?: GalleryOptions): string {
  const title = esc(opts?.title ?? 'Leaf 分享')
  const generated = esc(opts?.generatedAt ?? new Date().toISOString().slice(0, 10))
  const password = opts?.password?.trim() ?? ''
  const expiresAt = Number.isFinite(opts?.expiresAt) ? Number(opts?.expiresAt) : 0
  const watermark = opts?.watermark?.trim() ?? ''
  const locked = Boolean(password) || expiresAt > 0
  const protectBits: string[] = []
  if (password) protectBits.push('密码保护')
  if (expiresAt) protectBits.push(`有效期至 ${esc(fmtExpiry(expiresAt))}`)
  if (watermark) protectBits.push('图片含水印')

  const cards = items
    .map((it) => {
      const tags = (it.tags ?? []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')
      const desc = it.description ? `<p class="desc">${esc(it.description)}</p>` : ''
      const mark = watermark ? ` data-watermark="${esc(watermark)}"` : ''
      return `<figure class="card">
  <a class="thumb" href="${esc(it.src)}" target="_blank" rel="noopener"${mark}><img src="${esc(it.src)}" alt="${esc(it.title)}" loading="lazy"></a>
  <figcaption><h2>${esc(it.title)}</h2>${desc}${tags ? `<div class="tags">${tags}</div>` : ''}
    <div class="comments" data-comments-for="${esc(it.src)}"></div>
    <button class="comment-add" type="button" data-comment-src="${esc(it.src)}" data-comment-title="${esc(it.title)}">添加评论</button>
  </figcaption>
</figure>`
    })
    .join('\n')

  const pwd = password ? passwordConfig(password) : null
  const config = JSON.stringify({
    salt: pwd?.salt ?? '',
    hash: pwd?.hash ?? '',
    iterations: pwd?.iterations ?? 0,
    expiresAt: expiresAt || 0
  }).replace(/</g, '\\u003c')

  const gate = locked
    ? `<div class="gate" id="leaf-gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
  <div class="gate-card">
    <p class="gate-kicker">LEAF SHARE</p>
    <h1 id="gate-title">${title}</h1>
    <p class="gate-msg" id="gate-msg">${
      password && expiresAt
        ? '此分享受密码保护，并有有效期限制。'
        : password
          ? '此分享受密码保护，请输入密码查看。'
          : `此分享有效期至 ${esc(fmtExpiry(expiresAt))}。`
    }</p>
    ${
      password
        ? `<form id="gate-form">
      <label class="sr-only" for="gate-password">访问密码</label>
      <input id="gate-password" type="password" autocomplete="current-password" placeholder="输入访问密码" autofocus>
      <button type="submit">查看分享</button>
    </form>`
        : ''
    }
    <p class="gate-hint">密码与有效期只限制本页展示；图片文件本身未加密。</p>
  </div>
</div>`
    : ''

  const protection = protectBits.length
    ? `<div class="meta">${esc(protectBits.join(' · '))}</div>`
    : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
body{margin:0;padding:32px 20px;font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f6f4;color:#1d1d1f}
body.locked{overflow:hidden}
body.locked header,body.locked main,body.locked footer{display:none}
header{max-width:1200px;margin:0 auto 24px}
h1{margin:0 0 4px;font-size:22px}
.meta{color:#6b6b70;font-size:12px}
.grid{max-width:1200px;margin:0 auto;display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.card{margin:0;background:#fff;border:1px solid #e5e5e0;border-radius:10px;overflow:hidden}
.thumb{position:relative;display:block;overflow:hidden;background:#eee}
.card img{display:block;width:100%;height:220px;object-fit:cover;background:#eee}
.thumb[data-watermark]::after{content:attr(data-watermark);position:absolute;right:10px;bottom:10px;max-width:calc(100% - 20px);padding:3px 7px;border:1px solid rgba(255,255,255,.55);border-radius:4px;background:rgba(0,0,0,.28);color:#fff;font-size:11px;line-height:1.4;letter-spacing:.04em;text-shadow:0 1px 2px rgba(0,0,0,.55);transform:rotate(-14deg);transform-origin:right bottom;pointer-events:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
figcaption{padding:10px 12px 12px}
h2{margin:0;font-size:13px;font-weight:600;word-break:break-all}
.desc{margin:4px 0 0;font-size:12px;color:#555}
.tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.tag{padding:1px 6px;border-radius:999px;background:#eef2ee;color:#3d5a40;font-size:10px}
footer{max-width:1200px;margin:28px auto 0;color:#8a8a8e;font-size:11px}
.notice{max-width:1200px;margin:14px auto 0;color:#6b6b70;font-size:11px}
.tools{max-width:1200px;margin:10px auto 0}
.tools button{padding:5px 10px;border:1px solid #d9d8d0;border-radius:7px;background:#fff;color:#3d5a40;font:inherit;font-size:11px;cursor:pointer}
.tools button:hover{border-color:#3d5a40}
.comments{margin-top:8px;display:flex;flex-direction:column;gap:5px}
.comment{display:block;padding:6px 8px;border-radius:6px;background:#f3f3ef;font-size:11px;line-height:1.55}
.comment b{display:block;color:#3d5a40;font-size:10px;font-weight:600}
.comment time{color:#8a8a8e;font-size:9.5px;font-weight:400;margin-left:5px}
.comment span{display:block;color:#4a4a4f;word-break:break-word}
.comment-add{margin-top:8px;padding:0;border:0;background:none;color:#3d5a40;font:inherit;font-size:10.5px;cursor:pointer}
.comment-add:hover{text-decoration:underline}
.comment-dialog{width:min(420px,calc(100% - 32px));padding:0;border:1px solid #dddcd4;border-radius:12px;background:#fff;color:#1d1d1f;box-shadow:0 24px 70px -30px rgba(0,0,0,.5)}
.comment-dialog::backdrop{background:rgba(0,0,0,.32)}
.comment-dialog form{display:flex;flex-direction:column;gap:10px;padding:20px}
.comment-dialog h2{margin:0;font-size:17px}
.comment-target{margin:0;color:#6b6b70;font-size:11px}
.comment-dialog input,.comment-dialog textarea{width:100%;padding:8px 10px;border:1px solid #d9d8d0;border-radius:7px;background:#fff;color:#1d1d1f;font:inherit;font-size:12px;outline:none}
.comment-dialog textarea{min-height:90px;resize:vertical}
.comment-dialog input:focus,.comment-dialog textarea:focus{border-color:#3d5a40;box-shadow:0 0 0 3px rgba(61,90,64,.12)}
.comment-actions{display:flex;justify-content:flex-end;gap:8px}
.comment-actions button{height:32px;padding:0 12px;border:1px solid #d9d8d0;border-radius:7px;background:#fff;color:#1d1d1f;font:inherit;font-size:12px;cursor:pointer}
.comment-actions button.primary{border-color:#1d1d1f;background:#1d1d1f;color:#fff}
.gate{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 20% 20%,#eef3ee,#f6f6f4 62%)}
.gate-card{width:min(420px,100%);padding:30px 28px;border:1px solid #dddcd4;border-radius:14px;background:#fff;box-shadow:0 24px 60px -32px rgba(0,0,0,.4)}
.gate-kicker{margin:0 0 10px;color:#3d5a40;font-size:10px;font-weight:700;letter-spacing:.18em}
.gate h1{font-size:24px;line-height:1.3}
.gate-msg{margin:10px 0 18px;color:#5d5d62;font-size:13px}
.gate form{display:flex;gap:8px}
.gate input{flex:1;min-width:0;height:40px;padding:0 12px;border:1px solid #d9d8d0;border-radius:8px;background:#fff;color:#1d1d1f;font:inherit;outline:none}
.gate input:focus{border-color:#3d5a40;box-shadow:0 0 0 3px rgba(61,90,64,.12)}
.gate button{height:40px;padding:0 16px;border:0;border-radius:8px;background:#1d1d1f;color:#fff;font:inherit;font-weight:500;cursor:pointer}
.gate button:hover{background:#3d5a40}
.gate-hint{margin:16px 0 0;color:#8a8a8e;font-size:10.5px;line-height:1.6}
@media(prefers-color-scheme:dark){body{background:#17171a;color:#eee}.card{background:#222226;border-color:#333}.desc{color:#b9b9be}.tag{background:#2d3a2f;color:#b7d3ba}.meta,footer,.notice,.comment-target{color:#8f8f96}.tools button{background:#222226;border-color:#3c3c43;color:#b7d3ba}.comment{background:#2a2a2f}.comment b{color:#b7d3ba}.comment span{color:#d7d7dc}.comment-add{color:#b7d3ba}.comment-dialog{background:#202024;border-color:#34343a;color:#eee}.comment-dialog input,.comment-dialog textarea{background:#17171a;border-color:#3c3c43;color:#eee}.comment-actions button{background:#202024;border-color:#3c3c43;color:#eee}.comment-actions button.primary{background:#eee;border-color:#eee;color:#17171a}.gate{background:radial-gradient(circle at 20% 20%,#1d2921,#17171a 62%)}.gate-card{background:#202024;border-color:#34343a}.gate-msg{color:#b9b9be}.gate input{background:#17171a;border-color:#3c3c43;color:#eee}.gate button{background:#eee;color:#17171a}.gate button:hover{background:#b7d3ba}}
</style>
</head>
<body${locked ? ' class="locked"' : ''}>
${gate}
<header><h1>${title}</h1><div class="meta">${items.length} 项 · 生成于 ${generated}</div>${protection}<div class="tools"><button type="button" id="export-comments" hidden>导出评论 JSON</button></div></header>
<main class="grid">
${cards}
</main>
<dialog id="leaf-comment-dialog" class="comment-dialog">
  <form method="dialog" id="comment-form">
    <h2>添加评论</h2>
    <p class="comment-target" id="comment-target"></p>
    <label class="sr-only" for="comment-author">你的名字</label>
    <input id="comment-author" maxlength="40" placeholder="你的名字（可选）">
    <label class="sr-only" for="comment-text">评论内容</label>
    <textarea id="comment-text" maxlength="500" required placeholder="对这一项的评论"></textarea>
    <div class="comment-actions">
      <button type="button" id="comment-cancel">取消</button>
      <button type="submit" class="primary">保存评论</button>
    </div>
  </form>
</dialog>
${protectBits.length ? '<p class="notice">密码与有效期只限制本页展示，图片文件本身未加密；请勿把本目录当作公开下载站。</p>' : ''}
<footer>由 Leaf 导出。图片为相对路径，请保持 index.html 与图片在同一目录。评论保存在本机浏览器，可用「导出评论 JSON」归档。</footer>
<script type="application/json" id="leaf-share-config">${config}</script>
<script>
(function(){
  var cfgEl=document.getElementById('leaf-share-config');
  var gate=document.getElementById('leaf-gate');
  if(!cfgEl||!gate) return;
  var cfg=JSON.parse(cfgEl.textContent||'{}');
  var msg=document.getElementById('gate-msg');
  var form=document.getElementById('gate-form');
  function unlock(){
    document.body.classList.remove('locked');
    gate.parentNode.removeChild(gate);
  }
  function expired(){
    if(!cfg.expiresAt||Date.now()<=cfg.expiresAt) return false;
    if(msg) msg.textContent='此分享已于 '+new Date(cfg.expiresAt).toISOString().slice(0,10)+' 过期，请联系分享者获取新链接。';
    if(form) form.hidden=true;
    return true;
  }
  function sameHex(a,b){
    if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false;
    var diff=0;
    for(var i=0;i<a.length;i++) diff|=a.charCodeAt(i)^b.charCodeAt(i);
    return diff===0;
  }
  function fromHex(s){
    var out=new Uint8Array(s.length/2);
    for(var i=0;i<out.length;i++) out[i]=parseInt(s.substr(i*2,2),16);
    return out;
  }
  if(expired()) return;
  if(!cfg.hash||!cfg.salt){ unlock(); return; }
  if(!window.crypto||!window.crypto.subtle){
    if(msg) msg.textContent='当前浏览器不支持密码校验，请换用较新的浏览器打开。';
    if(form) form.hidden=true;
    return;
  }
  form.addEventListener('submit',function(ev){
    ev.preventDefault();
    var input=document.getElementById('gate-password');
    var value=input?input.value:'';
    if(!value){ if(msg) msg.textContent='请输入访问密码。'; return; }
    var enc=new TextEncoder();
    window.crypto.subtle.importKey('raw',enc.encode(value),'PBKDF2',false,['deriveBits']).then(function(key){
      return window.crypto.subtle.deriveBits({name:'PBKDF2',salt:fromHex(cfg.salt),iterations:cfg.iterations,hash:'SHA-256'},key,256);
    }).then(function(bits){
      var got=Array.prototype.map.call(new Uint8Array(bits),function(b){return ('0'+b.toString(16)).slice(-2)}).join('');
      if(sameHex(got,cfg.hash)){ unlock(); }
      else { if(msg) msg.textContent='密码不正确，请重试。'; if(input){input.value='';input.focus();} }
    }).catch(function(){ if(msg) msg.textContent='密码校验失败，请用较新的浏览器重试。'; });
  });
})();
</script>
<script>
(function(){
  var dialog=document.getElementById('leaf-comment-dialog');
  var form=document.getElementById('comment-form');
  var target=document.getElementById('comment-target');
  var exportBtn=document.getElementById('export-comments');
  if(!dialog||!form) return;
  var key='leaf-share-comments:'+location.pathname;
  var comments={};
  try{ comments=JSON.parse(localStorage.getItem(key)||'{}')||{}; }catch(e){ comments={}; }
  function persist(){ try{ localStorage.setItem(key,JSON.stringify(comments)); }catch(e){} }
  function render(){
    var has=false;
    document.querySelectorAll('[data-comments-for]').forEach(function(host){
      var src=host.getAttribute('data-comments-for')||'';
      var list=comments[src]||[];
      host.textContent='';
      for(var i=0;i<list.length;i++){
        var c=list[i]||{};
        var row=document.createElement('div'); row.className='comment';
        var who=document.createElement('b'); who.textContent=c.author||'匿名';
        var when=document.createElement('time'); when.textContent=String(c.at||'').slice(0,10); who.appendChild(when);
        var text=document.createElement('span'); text.textContent=c.text||'';
        row.appendChild(who); row.appendChild(text); host.appendChild(row);
      }
      if(list.length) has=true;
    });
    if(exportBtn) exportBtn.hidden=!has;
  }
  function openFor(src,title){
    form.reset();
    form.dataset.src=src;
    if(target) target.textContent=title?('评论：'+title):'';
    if(typeof dialog.showModal==='function') dialog.showModal();
    else dialog.setAttribute('open','');
  }
  function close(){ if(typeof dialog.close==='function') dialog.close(); else dialog.removeAttribute('open'); }
  document.querySelectorAll('.comment-add').forEach(function(btn){
    btn.addEventListener('click',function(){
      openFor(btn.getAttribute('data-comment-src')||'',btn.getAttribute('data-comment-title')||'');
    });
  });
  var cancel=document.getElementById('comment-cancel');
  if(cancel) cancel.addEventListener('click',close);
  form.addEventListener('submit',function(ev){
    ev.preventDefault();
    var textEl=document.getElementById('comment-text');
    var authorEl=document.getElementById('comment-author');
    var text=textEl?textEl.value.trim():'';
    if(!text) return;
    var src=form.dataset.src||'';
    if(!comments[src]) comments[src]=[];
    comments[src].push({author:authorEl&&authorEl.value.trim()?authorEl.value.trim():'匿名',text:text,at:new Date().toISOString()});
    persist(); render(); close();
  });
  if(exportBtn) exportBtn.addEventListener('click',function(){
    var payload={page:document.title,exportedAt:new Date().toISOString(),comments:comments};
    var blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    var url=URL.createObjectURL(blob);
    var a=document.createElement('a'); a.href=url; a.download='leaf-comments.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); },1000);
  });
  render();
})();
</script>
</body>
</html>
`
}
