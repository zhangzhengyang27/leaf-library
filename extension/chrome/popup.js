/** Leaf Clipper · popup：图片网格勾选 + 批量收藏（筛选/进度/失败重试） */
const tipEl = document.getElementById('tip')
const gridEl = document.getElementById('grid')
const countEl = document.getElementById('count')
const statusTextEl = document.getElementById('statusText')
const progressEl = document.getElementById('progress')
const saveBtn = document.getElementById('save')
const cancelBtn = document.getElementById('cancel')
const toggleBtn = document.getElementById('toggle')
const filterRow = document.getElementById('filterRow')
const domainFilterEl = document.getElementById('domainFilter')
const sizeFilterEl = document.getElementById('sizeFilter')
const formatFilterEl = document.getElementById('formatFilter')

let images = []
/** 按 URL 记录取消选择，筛选切换后索引变化也不会串选 */
const deselected = new Set()
/** C-03：失败项只重试失败，不重跑已成功的图 */
let pendingItems = null
let saving = false

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab
}

/** content script 未注入时（安装扩展前已打开的标签页）补注入 */
async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'leaf:getImages' })
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
  }
}

async function ping() {
  const resp = await chrome.runtime.sendMessage({ type: 'leaf:ping' })
  return resp && resp.ok
}

function shortSide(item) {
  const w = Number(item.w) || 0
  const h = Number(item.h) || 0
  if (!w && !h) return Infinity // 尺寸未知不因筛选被误删
  if (!w) return h
  if (!h) return w
  return Math.min(w, h)
}

function hostOf(item) {
  try {
    return new URL(item.url).hostname
  } catch {
    return ''
  }
}

function visibleImages() {
  const minSide = Number(sizeFilterEl.value) || 0
  const format = formatFilterEl.value
  const domain = domainFilterEl.value
  return images.filter((item) => {
    if (shortSide(item) < minSide) return false
    if (format && item.type !== format) return false
    if (domain && hostOf(item) !== domain) return false
    return true
  })
}

function populateDomainFilter() {
  const hosts = [...new Set(images.map(hostOf).filter(Boolean))].sort()
  for (const host of hosts) {
    const opt = document.createElement('option')
    opt.value = host
    opt.textContent = host
    domainFilterEl.appendChild(opt)
  }
}

function populateFormatFilter() {
  const types = [...new Set(images.map((i) => i.type).filter((t) => t && t !== 'other'))].sort()
  for (const type of types) {
    const opt = document.createElement('option')
    opt.value = type
    opt.textContent = type.toUpperCase()
    formatFilterEl.appendChild(opt)
  }
  filterRow.style.display = ''
}

function setStatus(text, isError) {
  statusTextEl.textContent = text
  statusTextEl.style.color = isError ? '#dc2626' : ''
}

function setProgress(done, total) {
  if (!total) {
    progressEl.style.display = 'none'
    return
  }
  progressEl.style.display = ''
  progressEl.max = total
  progressEl.value = done
}

function render() {
  const visible = visibleImages()
  gridEl.textContent = ''
  visible.forEach((item) => {
    const cell = document.createElement('div')
    cell.className = 'cell' + (deselected.has(item.url) ? ' off' : '')
    const img = document.createElement('img')
    img.src = item.url
    img.loading = 'lazy'
    img.title = item.url
    cell.appendChild(img)
    const tick = document.createElement('span')
    tick.className = 'tick'
    tick.textContent = '✓'
    cell.appendChild(tick)
    cell.addEventListener('click', () => {
      if (deselected.has(item.url)) deselected.delete(item.url)
      else deselected.add(item.url)
      render()
    })
    gridEl.appendChild(cell)
  })
  const n = visible.filter((i) => !deselected.has(i.url)).length
  countEl.textContent = `已选 ${n} / ${visible.length}`
  saveBtn.disabled = saving || (pendingItems ? pendingItems.length === 0 : n === 0)
  cancelBtn.style.display = saving ? '' : 'none'
  saveBtn.textContent = pendingItems
    ? `重试失败 (${pendingItems.length})`
    : saving
      ? '收藏中…'
      : '收藏选中'
}

/** C-01：批量保存进度由 background 主动推送 */
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'leaf:saveProgress') {
    setStatus(`保存中 ${msg.done}/${msg.total} · 成功 ${msg.saved} · 失败 ${msg.failed}`)
    setProgress(msg.done, msg.total)
  }
})

async function init() {
  try {
    const tab = await getActiveTab()
    if (!tab || !tab.id) {
      tipEl.textContent = '无法访问当前标签页'
      return
    }
    if (!(await ping())) {
      tipEl.innerHTML = '尚未连接 Leaf。<br />请点右上角「设置」填写地址与 Token。'
      return
    }
    await ensureContentScript(tab.id)
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'leaf:getImages' })
    images = (resp && resp.images) || []
    if (images.length === 0) {
      tipEl.textContent = '本页没有发现可收藏的图片'
      return
    }
    tipEl.style.display = 'none'
    gridEl.style.display = ''
    populateFormatFilter()
    populateDomainFilter()
    await loadFolders()
    render()
  } catch {
    // executeScript / sendMessage 失败（chrome:// 页、无 host 权限等）：
    // 不再停留在「正在读取页面图片…」，给出明确提示并停用操作
    tipEl.textContent = '此页面不支持剪藏'
    toggleBtn.disabled = true
    saveBtn.disabled = true
  }
}

/** F7.1：拉取文件夹清单填充选择器（失败静默 = 收藏到未分组） */
async function loadFolders() {
  const row = document.getElementById('folderRow')
  const sel = document.getElementById('folder')
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'leaf:getFolders' })
    const folders = (resp && resp.folders) || []
    sel.textContent = ''
    const none = document.createElement('option')
    none.value = ''
    none.textContent = '未分组'
    sel.appendChild(none)
    for (const f of folders) {
      const opt = document.createElement('option')
      opt.value = f.id
      opt.textContent = f.name
      sel.appendChild(opt)
    }
    row.style.display = ''
  } catch {
    row.style.display = 'none'
  }
}

toggleBtn.addEventListener('click', () => {
  const visible = visibleImages()
  const allSelected = visible.every((i) => !deselected.has(i.url))
  for (const item of visible) {
    if (allSelected) deselected.add(item.url)
    else deselected.delete(item.url)
  }
  render()
})

sizeFilterEl.addEventListener('change', render)
formatFilterEl.addEventListener('change', render)
domainFilterEl.addEventListener('change', render)

cancelBtn.addEventListener('click', () => {
  if (!saving) return
  cancelBtn.disabled = true
  setStatus('正在取消，已开始的图片会保存完…')
  chrome.runtime.sendMessage({ type: 'leaf:cancelSave' }).catch(() => {})
})

saveBtn.addEventListener('click', async () => {
  if (saving) return
  const items = pendingItems ?? visibleImages().filter((i) => !deselected.has(i.url))
  if (items.length === 0) return
  const isRetry = Boolean(pendingItems)
  saving = true
  saveBtn.disabled = true
  saveBtn.textContent = isRetry ? '重试中…' : '收藏中…'
  setStatus(isRetry ? `重试 ${items.length} 张…` : `准备收藏 ${items.length} 张…`)
  setProgress(0, items.length)
  const folder = document.getElementById('folder').value

  let resp = null
  try {
    resp = await chrome.runtime.sendMessage({ type: 'leaf:save', items, folder })
  } catch (err) {
    resp = { ok: false, error: String(err) }
  }
  saving = false
  cancelBtn.disabled = false

  if (resp && resp.canceled) {
    const failed = resp.failed || []
    const remaining = resp.remaining || []
    pendingItems = failed.length + remaining.length ? [...failed, ...remaining] : null
    setStatus(
      `已取消：成功 ${resp.saved}/${resp.total} 张${pendingItems ? `，${pendingItems.length} 张未完成` : ''}`,
      true
    )
    setProgress(0, 0)
  } else if (resp && resp.ok) {
    pendingItems = resp.failed && resp.failed.length ? resp.failed : null
    setStatus(
      pendingItems
        ? `已收藏 ${resp.saved}/${resp.total} 张，${pendingItems.length} 张失败，可重试`
        : `已收藏 ${resp.saved}/${resp.total} 张到 Leaf`,
      Boolean(pendingItems)
    )
    setProgress(resp.total || items.length, resp.total || items.length)
  } else if (resp && resp.error === 'not-configured') {
    setStatus('未配置 Leaf 地址/Token', true)
    setProgress(0, 0)
  } else {
    pendingItems = resp && resp.failed && resp.failed.length ? resp.failed : items
    setStatus(`失败：${(resp && resp.error) || '未知错误'}`, true)
    setProgress(0, 0)
  }
  render()
})

init()
