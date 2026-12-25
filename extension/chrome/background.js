/**
 * Leaf Clipper · Background service worker（MV3）
 *
 * 职责：持有连接配置（chrome.storage.local），把 popup/content 传来的图片
 * 逐张 POST 到 Leaf ClipServer（由应用下载入库，规避扩展跨域与 CSP 限制）。
 * - http(s) 图片 → POST /api/v1/photos/fromUrl（Leaf 服务端下载，带 SSRF 防护）
 * - data: 图片   → POST /api/v1/photos/fromBase64
 */

const DEFAULT_CONFIG = { baseUrl: 'http://127.0.0.1:0', token: '' }
/** C-01：每次批量保存一个 token，取消时递增让旧 worker 退出 */
let batchToken = 0

async function getConfig() {
  const cfg = await chrome.storage.local.get(['baseUrl', 'token'])
  return {
    baseUrl: (cfg.baseUrl || DEFAULT_CONFIG.baseUrl).replace(/\/+$/, ''),
    token: cfg.token || ''
  }
}

/** Leaf 侧端口是随机回退的：baseUrl 带端口 0 视为未配置 */
function isConfigured(cfg) {
  return Boolean(cfg.token) && !/:0$/.test(cfg.baseUrl)
}

async function saveOne(item, cfg) {
  const isData = item.url.startsWith('data:')
  const endpoint = isData ? '/api/v1/photos/fromBase64' : '/api/v1/photos/fromUrl'
  const body = isData
    ? { data: item.url, title: item.title || '' }
    : { url: item.url, title: item.title || '' }
  // F7.1：可选目标文件夹
  if (item.folder) body.folder = item.folder
  const resp = await fetch(cfg.baseUrl + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-leaf-token': cfg.token },
    body: JSON.stringify(body)
  })
  const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }))
  return { ...data, httpStatus: resp.status }
}

/** C-03：网络错误 / 429 / 5xx 才重试；4xx 参数错误重试也不会成功 */
function isRetryable(res) {
  return (
    !res ||
    res.httpStatus === undefined ||
    res.httpStatus === 429 ||
    (res.httpStatus >= 500 && res.httpStatus <= 599)
  )
}

async function saveWithRetry(item, cfg, maxAttempts = 3) {
  let last = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      last = await saveOne(item, cfg)
      if (last && last.ok) return last
      if (!isRetryable(last)) return last
    } catch (err) {
      last = { ok: false, error: String(err) }
    }
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt))
    }
  }
  return last || { ok: false, error: 'unknown error' }
}

/**
 * C-01/C-03：最多 4 路并发保存，每张最多 3 次尝试；
 * 成功/失败都回报进度，失败项带原始 item 供 popup 只重试失败。
 */
async function saveBatch(items, cfg, folder) {
  const token = ++batchToken
  let saved = 0
  let done = 0
  const failed = []
  let cursor = 0

  async function worker() {
    while (true) {
      if (token !== batchToken) return
      const i = cursor++
      if (i >= items.length) return
      const item = { ...items[i], folder }
      const res = await saveWithRetry(item, cfg)
      if (res && res.ok) saved += 1
      else failed.push({ ...item, error: (res && res.error) || 'unknown error' })
      done += 1
      try {
        chrome.runtime.sendMessage({
          type: 'leaf:saveProgress',
          done,
          total: items.length,
          saved,
          failed: failed.length
        })
      } catch {
        // popup 已关闭：进度丢失可容忍，后台继续
      }
    }
  }

  const workers = Array.from({ length: Math.min(4, items.length) }, () => worker())
  await Promise.all(workers)
  return {
    saved,
    failed,
    canceled: token !== batchToken,
    remaining: token !== batchToken ? items.slice(cursor) : []
  }
}

/** F7.1：右键菜单反馈徽标（无需 notifications 权限） */
function flashBadge(text, color) {
  // SW 可能随时被回收：设置/清除徽标失败都容忍（下次 flash 会覆盖，不影响主流程）
  try {
    chrome.action.setBadgeText({ text })
    chrome.action.setBadgeBackgroundColor({ color })
    setTimeout(() => {
      try {
        chrome.action.setBadgeText({ text: '' })
      } catch {
        // 清除失败可容忍
      }
    }, 2500)
  } catch {
    // 设置失败可容忍
  }
}

// 右键菜单：图片上「收藏图片到 Leaf」（F7.1）
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'leaf-save-image',
      title: '收藏图片到 Leaf',
      contexts: ['image']
    })
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'leaf-save-image' || !info.srcUrl) return
  ;(async () => {
    const cfg = await getConfig()
    if (!isConfigured(cfg)) {
      flashBadge('!', '#dc2626')
      return
    }
    try {
      const res = await saveOne(
        { url: info.srcUrl, title: (tab && tab.title) || '', folder: cfg.lastFolder || '' },
        cfg
      )
      flashBadge(res && res.ok ? '✓' : '!', res && res.ok ? '#16a34a' : '#dc2626')
    } catch {
      flashBadge('!', '#dc2626')
    }
  })()
})

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'leaf:ping') {
    ;(async () => {
      const cfg = await getConfig()
      if (!isConfigured(cfg)) {
        sendResponse({ ok: false, error: '未配置：请先在扩展选项里填写 Leaf 地址与 Token' })
        return
      }
      try {
        const resp = await fetch(cfg.baseUrl + '/api/v1/ping', {
          headers: { 'x-leaf-token': cfg.token }
        })
        sendResponse({ ok: resp.ok })
      } catch (err) {
        sendResponse({ ok: false, error: String(err) })
      }
    })()
    return true
  }

  if (msg && msg.type === 'leaf:getFolders') {
    ;(async () => {
      const cfg = await getConfig()
      if (!isConfigured(cfg)) {
        sendResponse({ ok: false, error: 'not-configured', folders: [] })
        return
      }
      try {
        const resp = await fetch(cfg.baseUrl + '/api/v1/folders', {
          headers: { 'x-leaf-token': cfg.token }
        })
        const data = await resp.json()
        sendResponse({ ok: Boolean(data && data.ok), folders: (data && data.folders) || [] })
      } catch (err) {
        sendResponse({ ok: false, error: String(err), folders: [] })
      }
    })()
    return true
  }

  if (msg && msg.type === 'leaf:cancelSave') {
    batchToken++
    sendResponse({ ok: true })
    return undefined
  }

  if (msg && msg.type === 'leaf:save') {
    // 形状校验：items 必须是数组，异常也要 sendResponse（否则 popup 永久等待）
    const items = Array.isArray(msg.items) ? msg.items : null
    ;(async () => {
      if (!items) {
        sendResponse({
          ok: false,
          error: 'invalid payload: msg.items 必须是数组',
          saved: 0,
          total: 0
        })
        return
      }
      const cfg = await getConfig()
      if (!isConfigured(cfg)) {
        sendResponse({ ok: false, error: 'not-configured', saved: 0, total: items.length })
        return
      }
      try {
        const { saved, failed, canceled, remaining } = await saveBatch(items, cfg, msg.folder || '')
        sendResponse({
          ok: saved > 0,
          saved,
          total: items.length,
          failed,
          canceled,
          remaining,
          error: failed.length > 0 ? failed[0].error || '部分失败' : ''
        })
      } catch (err) {
        sendResponse({
          ok: false,
          saved: 0,
          total: items.length,
          failed: items.map((it) => ({ ...it, error: String(err) })),
          error: String(err)
        })
      }
    })()
    return true
  }

  return undefined
})
