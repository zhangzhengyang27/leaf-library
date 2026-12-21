<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { LauncherPageDef } from '@shared/frond/launcherPages'
import { LAUNCHER_PAGE_LABELS } from '@shared/frond/launcherPages'
import { EMOJI_LIST } from '@shared/frond/emojiData'
import { parseQuickLinks } from '@shared/frond/quicklinks'
import type { ProcessInfo } from '@shared/frond/systemTools'
import QuickSettingsInline from './inline/QuickSettingsInline.vue'
import CapsuleSettingsInline from './inline/CapsuleSettingsInline.vue'
import CalendarInline from './inline/CalendarInline.vue'
import FormInline from './inline/FormInline.vue'

const props = defineProps<{ page: LauncherPageDef }>()
const emit = defineEmits<{ close: []; openRoute: [route: string]; openPage: [id: string] }>()

interface Line {
  id: string
  title: string
  subtitle?: string
  action?: () => void | Promise<void>
}

const loading = ref(false)
const lines = ref<Line[]>([])
const info = ref('')
const copied = ref('')
const queryTerm = ref('')
const killArmedPid = ref<number | null>(null)
const trashEmptyArmed = ref(false)

const DEFAULT_QUICKLINKS: Array<{ name: string; template: string }> = [
  { name: '百度', template: 'https://www.baidu.com/s?wd={q}' },
  { name: '必应', template: 'https://www.bing.com/search?q={q}' },
  { name: 'Google', template: 'https://www.google.com/search?q={q}' },
  { name: 'Bilibili', template: 'https://search.bilibili.com/all?keyword={q}' },
  { name: 'GitHub', template: 'https://github.com/search?q={q}' },
  { name: '维基百科', template: 'https://zh.wikipedia.org/w/index.php?search={q}' }
]

const emojiResults = computed(() => {
  const q = queryTerm.value.trim().toLowerCase()
  if (!q) return EMOJI_LIST
  return EMOJI_LIST.filter(
    (e) => e.name.toLowerCase().includes(q) || e.keywords.toLowerCase().includes(q) || e.char === q
  )
})

const PLUGINS = [
  ['base64', 'Base64 编码 / 解码'],
  ['baseconvert', '进制转换'],
  ['colorpicker', '颜色格式转换与取色'],
  ['contrast', 'WCAG 对比度计算'],
  ['cron', 'Cron 表达式解释与下次执行时间'],
  ['csvjson', 'CSV ↔ JSON 转换'],
  ['currency', '汇率换算'],
  ['hash', 'MD5 / SHA 系列摘要'],
  ['htmlentity', 'HTML 实体编解码'],
  ['jsonfmt', 'JSON 格式化 / 压缩 / 校验'],
  ['jsonyaml', 'JSON ↔ YAML 转换'],
  ['jwt', 'JWT 解码与检查'],
  ['lorem', '占位文本生成'],
  ['passwordgen', '强密码生成'],
  ['qrcode', '二维码生成'],
  ['quickfolders', '快捷文件夹打开'],
  ['regex', '正则测试'],
  ['textstats', '文本字数 / 行数统计'],
  ['timestamp', '时间戳 ↔ 日期转换'],
  ['urlcodec', 'URL 编解码'],
  ['uuid', 'UUID 生成'],
  ['contextdemo', '上下文动作示例插件']
]

async function copyText(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = `已复制：${label}`
  } catch {
    copied.value = '复制失败'
  }
}

/** 进程页两段式确认：第一次点击仅武装，第二次点击同一 PID 才真正结束 */
async function handleKillProcess(proc: ProcessInfo): Promise<void> {
  if (killArmedPid.value !== proc.pid) {
    killArmedPid.value = proc.pid
    info.value = `再次点击 PID ${proc.pid}（${proc.displayName}）确认结束进程；点击其它项会取消`
    return
  }
  killArmedPid.value = null
  const res = await window.api.frond.system.processes.kill(proc.pid)
  await load()
  info.value = res.success
    ? `已结束进程：${proc.displayName}（PID ${proc.pid}）`
    : (res.error ?? '结束进程失败')
}

async function load(): Promise<void> {
  loading.value = true
  lines.value = []
  copied.value = ''
  info.value = ''
  try {
    const api = window.api.frond
    switch (props.page.id) {
      case 'snippets': {
        const page = await api.snippets.page(undefined, 6, 0)
        lines.value = page.items.map((s) => ({
          id: s.id,
          title: s.name,
          subtitle: s.contents[0]?.value?.slice(0, 40) ?? '（空片段）',
          action: () => emit('openRoute', '/snippets')
        }))
        break
      }
      case 'notes': {
        const items = await api.notes.list()
        lines.value = items.slice(0, 6).map((n) => ({
          id: n.id,
          title: n.title || '未命名笔记',
          subtitle: new Date(n.updatedAt).toLocaleString(),
          action: () => emit('openRoute', '/notes')
        }))
        break
      }
      case 'reminders': {
        const items = await api.reminders.list({ isCompleted: false, isDeleted: false })
        lines.value = items.slice(0, 10).map((r) => ({
          id: r.id,
          title: r.title,
          subtitle: r.remindAt ? new Date(r.remindAt).toLocaleString() : '无提醒时间',
          action: () => emit('openRoute', '/reminders')
        }))
        break
      }
      case 'focus':
      case 'focus-stats': {
        const states = await api.pomodoro.timerStates()
        const stats = await api.pomodoro.statistics()
        info.value = `今日完成 ${stats.today.total} 个番茄 · 专注 ${stats.today.work} 分钟 · 本周 ${stats.week.total} 个`
        lines.value = [
          {
            id: 'open',
            title: Object.keys(states).length > 0 ? '继续 / 查看番茄钟' : '打开番茄钟',
            subtitle: '三模式计时 · 任务管理',
            action: () => emit('openRoute', '/pomodoro')
          }
        ]
        break
      }
      case 'system-info': {
        const appInfo = await api.app.info()
        info.value = [
          `平台 ${appInfo.platform}`,
          `Electron ${appInfo.versions.electron}`,
          `应用域数据库 ${appInfo.appDbPath}`,
          `资源库数据库 ${appInfo.libraryDbPath}`
        ].join(' · ')
        break
      }
      case 'plugins': {
        const result = await api.plugins.list()
        info.value = `已安装 ${result.plugins.length} 个启动器插件${
          result.invalid.length > 0 ? ` · ${result.invalid.length} 个清单无效已跳过` : ''
        } · 根目录 ${result.rootDir}`
        lines.value = result.plugins.map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.enabled ? '已启用' : '已停用'} · v${p.version} · ${p.commands.length} 个命令 · ${p.description || p.id}`,
          action: p.enabled
            ? () => {
                void api.plugins.open(p.id, p.commands[0]?.code)
              }
            : undefined
        }))
        if (lines.value.length === 0) {
          lines.value = PLUGINS.map(([id, title]) => ({
            id,
            title,
            subtitle: '内置插件资源缺失（resources/frond-plugins）'
          }))
        }
        break
      }
      case 'clipboard': {
        const entries = await api.clipboard.list(queryTerm.value, 30)
        const stats = await api.clipboard.stats()
        info.value =
          stats.total > 0
            ? `共 ${stats.total} 条剪贴板历史（置顶 ${stats.pinned} 条，AES 加密存储）`
            : '暂无剪贴板历史。复制文本后由 watcher 或命令写入，这里可搜索并一键再次复制。'
        lines.value = entries.map((e) => ({
          id: e.id,
          title: e.text.replace(/\s+/g, ' ').slice(0, 60) || '（空白）',
          subtitle: `${new Date(e.createdAt).toLocaleString()} · ${e.charCount} 字${e.pinned ? ' · 已置顶' : ''}`,
          action: () => copyText(e.text, e.text.slice(0, 20))
        }))
        break
      }
      case 'files': {
        const status = await api.files.status()
        if (status.roots.length === 0) {
          info.value = '尚未建立文件索引：选择一个或多个目录后即可按文件名模糊搜索。'
          lines.value = [
            {
              id: 'pick-roots',
              title: '选择目录并建立索引',
              subtitle: '跳过 node_modules / .git 等噪音目录，最多 8000 项',
              action: async () => {
                const roots = await api.files.pickRoots()
                if (roots.length === 0) return
                await api.files.indexRoots(roots)
                await load()
              }
            }
          ]
        } else {
          const hits = await api.files.search(queryTerm.value, 20)
          info.value = `已索引 ${status.indexedCount} 个文件 · ${status.roots.length} 个根目录 · 更新于 ${new Date(status.updatedAt).toLocaleString()}`
          lines.value = hits.map((h) => ({
            id: h.path,
            title: h.name,
            subtitle: h.dir,
            action: () => void api.files.open(h.path)
          }))
        }
        break
      }
      case 'shots': {
        const summary = await api.shots.sync()
        const entries = await api.shots.search(queryTerm.value, 20)
        info.value =
          summary.total > 0
            ? `已索引 ${summary.total} 张截图（待 OCR ${summary.pending} 张 · 已 OCR ${summary.done} 张）· 扫描目录：${summary.dirs.join('、') || '（无）'}`
            : `还没有可索引的截图。在 Leaf 中完成一次截图后会立即登记；当前扫描目录：${summary.dirs.join('、') || '（无）'}`
        lines.value = entries.map((entry) => ({
          id: entry.filePath,
          title: entry.fileName,
          subtitle: `${new Date(entry.capturedAt).toLocaleString()} · ${Math.max(1, Math.round(entry.fileSize / 1024))} KB · ${
            entry.ocrStatus === 'done'
              ? '已 OCR'
              : entry.ocrStatus === 'failed'
                ? 'OCR 失败'
                : '待 OCR'
          }`,
          action: () => void api.shots.open(entry.filePath)
        }))
        const quickActions: typeof lines.value = []
        if (summary.total > 0) {
          quickActions.push({
            id: 'copy-latest-shot',
            title: '复制最近截图到剪贴板',
            subtitle: '把最新一张截图写入系统剪贴板，随后可直接粘贴',
            action: async () => {
              const res = await api.shots.copyLatest()
              info.value = res.ok
                ? `已复制：${res.fileName ?? '最近截图'}（可直接粘贴）`
                : `复制失败：${res.error ?? '未知错误'}`
            }
          })
        }
        if (summary.pending > 0) {
          quickActions.push({
            id: 'ocr-pending',
            title: `回填 OCR（最多 5 张，当前待处理 ${summary.pending} 张）`,
            subtitle: '复用 Leaf 本地 tesseract.js 离线识别，完成后可按截图内文字搜索',
            action: async () => {
              info.value = '正在识别截图文字…'
              const res = await api.shots.ocrPending(5)
              info.value = `OCR 完成：成功 ${res.done} 张，失败 ${res.failed} 张，剩余待处理 ${res.pending} 张`
              await load()
            }
          })
        }
        lines.value = [...quickActions, ...lines.value]
        if (lines.value.length === 0 && summary.total > 0) {
          lines.value = [
            {
              id: 'no-match-shots',
              title: '没有匹配的截图',
              subtitle: '试试其它文件名关键词，或留空显示最近 20 张',
              action: async () => {
                queryTerm.value = ''
                await load()
              }
            }
          ]
        }
        break
      }
      case 'schedule': {
        const all = await api.reminders.list({ isCompleted: false, isDeleted: false })
        let calendarEvents: Array<{
          id: string
          title: string
          startMs: number
          isAllDay: boolean
          provider: 'local' | 'system'
          meeting: { url: string; provider: string } | null
        }> = []
        try {
          const res = await api.calendar.schedule(7)
          calendarEvents = res.events
        } catch {
          calendarEvents = []
        }
        const dayStart = new Date()
        dayStart.setHours(0, 0, 0, 0)
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000 - 1)
        const now = Date.now()
        const scheduled = all
          .map((r) => ({ ...r, at: r.remindAt ?? r.dueAt ?? 0 }))
          .filter((r) => r.at > 0)
          .sort((a, b) => a.at - b.at)
        const calendarEntries = calendarEvents.map((ev) => ({
          at: ev.startMs,
          line: {
            id: `cal-${ev.id || ev.startMs}`,
            title: ev.title,
            subtitle: `${ev.isAllDay ? '全天' : new Date(ev.startMs).toLocaleString()} · ${
              ev.provider === 'system' ? '系统日历' : '本地日历'
            }${ev.meeting ? ` · ${ev.meeting.provider} 会议（点击打开）` : ''}`,
            ...(ev.meeting
              ? {
                  action: async () => {
                    const ok = await api.launcher.openExternal(ev.meeting!.url)
                    info.value = ok ? `已打开会议链接：${ev.title}` : '打开会议链接失败'
                  }
                }
              : {})
          }
        }))
        const reminderEntries = scheduled.map((r) => {
          const isToday = r.at >= dayStart.getTime() && r.at <= dayEnd.getTime()
          const when = r.at < now ? '已过期' : isToday ? '今天' : '即将'
          return {
            at: r.at,
            line: {
              id: r.id,
              title: r.title,
              subtitle: `${when} · ${new Date(r.at).toLocaleString()} · ${r.remindAt ? '提醒' : '截止'}`,
              action: async () => {
                await api.reminders.complete(r.id)
                await load()
              }
            }
          }
        })
        const merged = [...calendarEntries, ...reminderEntries]
          .sort((a, b) => a.at - b.at)
          .slice(0, 12)
        info.value =
          calendarEvents.length > 0 || all.length > 0
            ? `未来 7 天日程 ${calendarEvents.length} 条；未完成提醒 ${all.length} 条（其中 ${scheduled.length} 条已安排时间）`
            : '暂无日程与提醒：可在「日历」或「提醒」页面创建，并在启动器中查看。'
        lines.value = merged.map((entry) => entry.line)
        break
      }
      case 'emoji': {
        info.value = `共 ${EMOJI_LIST.length} 个常用 Emoji：输入中文或英文关键词过滤，点击即复制到剪贴板`
        break
      }
      case 'quicklink': {
        const defaults = DEFAULT_QUICKLINKS.map((q, i) => ({ id: `default-${i}`, ...q }))
        let custom: Array<{ id: string; name: string; template: string }> = []
        try {
          const parsed = parseQuickLinks(await api.prefs.get('frond.quicklinks'))
          custom = parsed.map((item, i) => ({ id: `custom-${i}`, ...item }))
        } catch {
          custom = []
        }
        const links = [...defaults, ...custom]
        info.value = `共 ${links.length} 个链接（自定义 ${custom.length} 个）：输入关键词后点击在系统浏览器打开；自定义可在偏好设置「效率模块 › 快捷链接」管理`
        lines.value = links.map((link) => ({
          id: link.id,
          title: link.name,
          subtitle: link.template,
          action: async () => {
            let url = link.template
            if (url.includes('{q}')) {
              const q = queryTerm.value.trim()
              if (!q) {
                info.value = '请先在上方输入搜索关键词'
                return
              }
              url = url.split('{q}').join(encodeURIComponent(q))
            }
            const ok = await api.launcher.openExternal(url)
            info.value = ok ? `已在浏览器打开：${url}` : '打开失败：仅支持 http/https 链接'
          }
        }))
        break
      }
      case 'mcp-call': {
        const commands = await api.mcp.toolCommands()
        info.value =
          commands.length > 0
            ? `已缓存 ${commands.length} 个 MCP 工具（在「设置 › MCP 工具」连接服务器后更新）`
            : '暂无 MCP 工具：请先在「设置 › MCP 工具」添加并连接服务器。'
        lines.value = commands.map((c) => ({
          id: `${c.serverId}:${c.tool}`,
          title: `${c.serverLabel} · ${c.tool}`,
          subtitle: `${c.description || '（无描述）'}${c.policy === 'ask' ? ' · 需确认' : ''}${
            c.args.length > 0
              ? ` · 参数：${c.args.map((a) => `${a.name}${a.required ? '*' : ''}`).join(', ')}`
              : ''
          }`,
          action: async () => {
            const args: Record<string, string> = {}
            for (const pair of queryTerm.value.split('&')) {
              const idx = pair.indexOf('=')
              if (idx > 0) args[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim()
            }
            info.value = '执行中…'
            try {
              const res = await api.mcp.runTool(c.serverId, c.tool, args)
              info.value = res.ok
                ? res.text.slice(0, 600) || '（工具无文本输出）'
                : `执行失败：${res.error ?? '未知错误'}`
            } catch (e) {
              info.value = `执行失败：${e instanceof Error ? e.message : String(e)}`
            }
          }
        }))
        break
      }
      case 'ai': {
        const status = await api.ai.status()
        const prompt = queryTerm.value.trim()
        if (!status.configured) {
          info.value = `未配置 ${status.label} API Key，请先到「设置 › AI」配置文本模型（当前模型 ${status.model}）`
          lines.value = []
          break
        }
        if (!prompt) {
          info.value = `当前文本模型：${status.label} · ${status.model}（复用 Leaf 文本 AI 配置）。输入问题后按回车提问。`
          lines.value = []
          break
        }
        info.value = 'AI 思考中…'
        const res = await api.ai.ask(prompt)
        if (!res.ok) {
          info.value = `AI 请求失败：${res.error ?? '未知错误'}`
          lines.value = []
          break
        }
        info.value = res.text || '（模型返回空内容）'
        lines.value = [
          {
            id: 'copy-ai-answer',
            title: '复制回答',
            subtitle: `${res.provider} · ${res.model}`,
            action: () => copyText(res.text ?? '', '已复制回答')
          }
        ]
        break
      }
      case 'dictionary': {
        const word = queryTerm.value.trim()
        if (!word) {
          info.value = '输入英文单词后按回车，查询免费在线词典（dictionaryapi.dev）；点击释义可复制'
          lines.value = []
          break
        }
        info.value = `正在查询 “${word}”…`
        const defs = await api.dictionary.query(word)
        if (defs.length === 0) {
          info.value = `没有找到 “${word}” 的释义，请检查拼写或稍后重试`
          lines.value = []
          break
        }
        info.value = `${defs[0]?.word ?? word}${defs[0]?.phonetic ? ` ${defs[0].phonetic}` : ''} · 共 ${defs.length} 条词条`
        const rows: Array<{ id: string; title: string; subtitle?: string; action?: () => void }> =
          []
        let n = 0
        for (const d of defs) {
          for (const m of d.meanings ?? []) {
            for (const def of m.definitions ?? []) {
              const text = def.definition.trim()
              if (!text) continue
              n += 1
              rows.push({
                id: `def-${n}`,
                title: text,
                subtitle: `${m.partOfSpeech ?? '释义'}${def.example ? ` · 例：${def.example}` : ''}`,
                action: () => copyText(text, '已复制释义')
              })
              if (n >= 12) break
            }
            if (n >= 12) break
          }
          if (n >= 12) break
        }
        rows.push({
          id: 'open-dictionary',
          title: `在词典中打开 “${word}”`,
          subtitle: '在系统词典或在线词典页面中打开',
          action: () => void api.dictionary.open(word)
        })
        lines.value = rows
        break
      }
      case 'browser-tabs': {
        const result = await api.system.browserTabs.list()
        if (!result.supported) {
          info.value = result.reason ?? '当前环境未发现可读取的浏览器标签页'
          lines.value = []
          break
        }
        info.value =
          result.tabs.length > 0
            ? `共 ${result.tabs.length} 个浏览器标签页（点击切换到该标签）`
            : '未发现已打开的浏览器标签页'
        lines.value = result.tabs.map((tab) => ({
          id: tab.id,
          title: tab.title || '（无标题）',
          subtitle: `${tab.browser} · ${tab.url}`,
          action: async () => {
            const ok = await api.system.browserTabs.activate(tab)
            if (ok) emit('close')
            else info.value = '切换失败：浏览器可能已关闭或标签已失效'
          }
        }))
        break
      }
      case 'window-switcher': {
        const result = await api.system.windows.list()
        if (!result.ok) {
          info.value = result.reason ?? '当前环境无法枚举窗口'
          lines.value = []
          break
        }
        info.value =
          result.windows.length > 0
            ? `共 ${result.windows.length} 个可见窗口（点击激活到前台）`
            : '没有可切换的可见窗口'
        lines.value = result.windows.map((win) => ({
          id: win.id,
          title: win.title || '（无标题）',
          subtitle: `${win.appName} · PID ${win.pid}`,
          action: async () => {
            const ok = await api.system.windows.activate({
              pid: win.pid,
              title: win.title,
              occurrence: win.occurrence,
              handle: win.handle
            })
            if (ok) emit('close')
            else info.value = '切换窗口失败：窗口可能已关闭'
          }
        }))
        break
      }
      case 'kill-process': {
        const rows = await api.system.processes.list()
        info.value =
          rows.length > 0
            ? `共读取 ${rows.length} 个进程（按 CPU 降序显示前 30 个）；点击后需再次点击确认结束`
            : '未读取到进程列表'
        lines.value = rows.slice(0, 30).map((proc) => ({
          id: String(proc.pid),
          title: `${proc.displayName} · PID ${proc.pid}`,
          subtitle: `${proc.protected ? '受保护 · ' : ''}CPU ${proc.cpu}% · 内存 ${proc.mem}% · ${
            proc.command
          }`,
          action: proc.protected ? undefined : () => handleKillProcess(proc)
        }))
        break
      }
      case 'menu-bar': {
        const result = await api.system.menuBar.list()
        if (!result.ok) {
          info.value = result.reason ?? '当前环境无法读取菜单栏'
          lines.value = []
          break
        }
        info.value =
          result.items.length > 0
            ? `${result.app ?? '当前应用'}：共 ${result.items.length} 个菜单项（点击执行）`
            : `${result.app ?? '当前应用'} 没有可搜索的经典菜单项（Chrome / VS Code 等自绘菜单不提供系统菜单栏）`
        lines.value = result.items.map((item, index) => ({
          id: `menu-${index}-${item.pathLabel}-${item.title}`,
          title: item.title,
          subtitle: item.pathLabel || '顶层菜单',
          action: async () => {
            const res = await api.system.menuBar.trigger(item.segments, item.title)
            if (res.ok) emit('close')
            else info.value = res.error ?? '触发菜单失败'
          }
        }))
        break
      }
      case 'trash': {
        const items = await api.system.trash.list()
        info.value =
          items.length > 0
            ? `回收站共 ${items.length} 项：点击条目恢复到原位置（macOS 恢复到桌面）`
            : '回收站为空'
        const quickActions: Line[] = [
          {
            id: 'trash-open',
            title: '打开系统回收站',
            subtitle: '在文件管理器 / 系统回收站中查看',
            action: async () => {
              const ok = await api.system.trash.open()
              info.value = ok ? '已打开系统回收站' : '打开系统回收站失败'
            }
          }
        ]
        if (items.length > 0) {
          quickActions.push({
            id: 'trash-empty',
            title: trashEmptyArmed.value
              ? `再次点击确认清空回收站（${items.length} 项）`
              : '清空回收站',
            subtitle: '永久删除回收站内全部条目，不可撤销',
            action: async () => {
              if (!trashEmptyArmed.value) {
                trashEmptyArmed.value = true
                await load()
                info.value = '再次点击「清空回收站」确认永久删除全部条目'
                return
              }
              trashEmptyArmed.value = false
              const ok = await api.system.trash.empty()
              await load()
              info.value = ok ? '已清空回收站' : '清空回收站失败'
            }
          })
        }
        const itemLines: Line[] = items.slice(0, 50).map((item) => ({
          id: item.path,
          title: item.name,
          subtitle: `${item.type === 'folder' ? '文件夹' : '文件'} · ${Math.max(0, item.size)} 字节${
            item.deletedAt ? ` · ${new Date(item.deletedAt).toLocaleString()}` : ''
          } · 点击恢复`,
          action: async () => {
            const ok = await api.system.trash.restore(item.path)
            await load()
            info.value = ok
              ? `已恢复：${item.name}`
              : `恢复失败：${item.name}（可能目标位置不可写）`
          }
        }))
        lines.value = [...quickActions, ...itemLines]
        break
      }
      default:
        break
    }
  } catch (e) {
    info.value = `读取失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <div class="flex h-full flex-col gap-2">
    <div class="flex shrink-0 items-center gap-2 px-1">
      <button
        class="rounded-lg border border-line-subtle px-2 py-1 text-xs text-fg-secondary hover:bg-surface-hover"
        @click="emit('close')"
      >
        ← 返回
      </button>
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-fg-primary">{{ page.title }}</div>
        <div class="truncate text-2xs text-fg-muted">{{ page.hint }}</div>
      </div>
      <span
        class="shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium"
        :class="
          page.phase === 'ready' ? 'bg-brand-500/15 text-brand-600' : 'bg-surface-2 text-fg-muted'
        "
      >
        {{ LAUNCHER_PAGE_LABELS[page.phase] }}
      </span>
      <button
        v-if="page.route"
        class="shrink-0 rounded-lg bg-brand-500 px-2 py-1 text-xs font-medium text-white hover:bg-brand-600"
        @click="emit('openRoute', page.route)"
      >
        打开页面
      </button>
    </div>

    <QuickSettingsInline v-if="page.id === 'settings'" @open-route="emit('openRoute', $event)" />
    <CapsuleSettingsInline
      v-else-if="page.id === 'capsule'"
      @open-route="emit('openRoute', $event)"
    />
    <CalendarInline
      v-else-if="page.id === 'calendar'"
      @open-route="emit('openRoute', $event)"
      @open-page="emit('openPage', $event)"
    />
    <FormInline v-else-if="page.id === 'form'" @open-route="emit('openRoute', $event)" />

    <template v-else>
      <div
        v-if="
          page.id === 'clipboard' ||
          page.id === 'files' ||
          page.id === 'shots' ||
          page.id === 'dictionary' ||
          page.id === 'ai' ||
          page.id === 'mcp-call' ||
          page.id === 'emoji' ||
          page.id === 'quicklink'
        "
        class="shrink-0"
      >
        <input
          v-model="queryTerm"
          class="w-full rounded-lg border border-line-subtle bg-surface-1 px-2.5 py-1.5 text-xs text-fg-primary outline-none placeholder:text-fg-muted focus:border-brand-500"
          :placeholder="
            page.id === 'clipboard'
              ? '搜索剪贴板文本…'
              : page.id === 'files'
                ? '按文件名搜索已索引文件…'
                : page.id === 'shots'
                  ? '搜索截图：name:文件名 text:OCR文字 date:today…'
                  : page.id === 'dictionary'
                    ? '输入英文单词后回车查询…'
                    : page.id === 'ai'
                      ? '输入问题后回车发送给 AI…'
                      : page.id === 'emoji'
                        ? '搜索 Emoji（如 笑 / heart / check）…'
                        : page.id === 'quicklink'
                          ? '输入关键词，点击下方链接即打开…'
                          : '工具参数 name=value，多个用 & 连接（可选），点击工具执行'
          "
          @keyup.enter="
            (page.id === 'clipboard' ||
              page.id === 'files' ||
              page.id === 'shots' ||
              page.id === 'dictionary' ||
              page.id === 'ai') &&
            load()
          "
        />
      </div>

      <div v-if="copied" class="px-1 text-xs font-medium text-emerald-600">{{ copied }}</div>
      <div v-if="info" class="rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg-secondary">
        {{ info }}
      </div>

      <div v-if="loading" class="px-1 py-3 text-xs text-fg-muted">加载中…</div>

      <div
        v-else-if="page.id === 'emoji'"
        class="grid min-h-0 flex-1 grid-cols-8 content-start gap-1 overflow-y-auto rounded-lg bg-surface-2 p-2"
      >
        <button
          v-for="item in emojiResults"
          :key="item.char"
          class="flex h-9 items-center justify-center rounded-md text-lg leading-none hover:bg-surface-hover"
          :title="`${item.name} · ${item.keywords}`"
          @click="copyText(item.char, `${item.char} ${item.name}`)"
        >
          {{ item.char }}
        </button>
        <div
          v-if="emojiResults.length === 0"
          class="col-span-8 py-4 text-center text-xs text-fg-muted"
        >
          没有匹配的 Emoji
        </div>
      </div>

      <div v-else-if="lines.length > 0" class="min-h-0 flex-1 space-y-1 overflow-y-auto">
        <button
          v-for="line in lines"
          :key="line.id"
          class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
          :disabled="!line.action"
          @click="line.action?.()"
        >
          <span class="min-w-0 flex-1">
            <span class="block truncate text-xs font-medium text-fg-primary">{{ line.title }}</span>
            <span v-if="line.subtitle" class="block truncate text-2xs text-fg-muted">{{
              line.subtitle
            }}</span>
          </span>
        </button>
      </div>

      <div
        v-else-if="page.phase !== 'ready'"
        class="flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-subtle px-4 py-5 text-center"
      >
        <p class="text-xs font-medium text-fg-secondary">该页面尚未迁移到 Leaf</p>
        <p class="text-2xs text-fg-muted">
          计划阶段：{{ LAUNCHER_PAGE_LABELS[page.phase] }}。主进程能力与 UI 会随对应 Phase 接入，
          当前不会影响其它模块使用。
        </p>
        <button
          v-if="page.route"
          class="mt-1 rounded-lg bg-brand-500 px-2.5 py-1 text-xs font-medium text-white"
          @click="emit('openRoute', page.route!)"
        >
          前往现有入口
        </button>
      </div>

      <div
        v-else-if="page.id !== 'system-info' && page.id !== 'emoji' && !info"
        class="px-1 py-3 text-xs text-fg-muted"
      >
        暂无数据。{{ page.route ? '点击右上角「打开页面」进入完整管理页。' : '' }}
      </div>
    </template>
  </div>
</template>
