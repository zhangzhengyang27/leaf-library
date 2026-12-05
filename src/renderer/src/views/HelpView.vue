<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@components/AppIcon.vue'

const router = useRouter()
const query = ref('')
const userDataPath = ref('')
const dbPath = ref('')

interface Faq {
  q: string
  a: string
  tag: string
}

const faqs: Faq[] = [
  {
    tag: '导入',
    q: '导入后原文件会被移动吗？',
    a: '默认只登记路径，不动原文件；设置 › 存储可改为复制入库。移动/删除素材前请用库内操作，直接改磁盘路径会让素材失联。'
  },
  {
    tag: '导入',
    q: '为什么有些文件夹导入到一半停了？',
    a: '单次扫描有文件数与深度上限，触顶会在导入结果里提示“已截断/跳过 N 个”。按提示分批再导入剩余子目录即可。'
  },
  {
    tag: '整理',
    q: '标签、文件夹、智能文件夹怎么选？',
    a: '文件夹表达“放在哪”，标签表达“是什么”，智能文件夹保存一组筛选规则、自动更新。三者可以叠加，不必二选一。'
  },
  {
    tag: '搜索',
    q: '搜不到刚导入的素材？',
    a: '先确认左上角搜索范围是否包含当前库/文件夹；中文 1–2 字会走 LIKE 回退，大库会稍慢。缩略图/OCR 还在后台跑时，按文字搜可能暂时没有结果。'
  },
  {
    tag: 'AI',
    q: 'AI 会上传原图吗？',
    a: '视觉分析只上传压缩后的缩略图（长边 ≤768、≤200KB），不是原图；文本分析只发文件名、描述、OCR/文档正文。Key 只存本机，非 localhost 端点强制 HTTPS。'
  },
  {
    tag: 'AI',
    q: 'AI 批量任务能停吗？',
    a: '标题栏进度 chip 可暂停/继续/取消；取消只停止后续项，已写入的结果保留，操作历史里可撤销可撤销的类型。'
  },
  {
    tag: '数据',
    q: '数据库和备份在哪？',
    a: '都在应用数据目录：数据库 leaf.db，备份在 backups/。设置 › 存储可打开目录；换机时先退出应用，再整体拷贝库目录。'
  },
  {
    tag: '数据',
    q: '误删了素材还能找回吗？',
    a: '普通删除先进回收站；清空回收站或改过原文件后，只能从备份恢复。备份是数据库快照，不含原图，原图请依赖你自己的磁盘/网盘备份。'
  },
  {
    tag: '故障',
    q: '应用打不开/启动就报数据库错误？',
    a: '先别删数据目录。启动失败页可“用最近启动快照恢复 / 打开备份目录 / 退出”；仍不行时导出日志（设置 › 开发者）再反馈。'
  },
  {
    tag: '故障',
    q: '预览黑屏或视频不能播？',
    a: '图片/PDF/视频/Office 的失败卡会给出原因与“系统打开 / 复制路径”；图片和视频还能就地重建缩略图/封面。编码不支持的视频请先用系统播放器确认。'
  },
  {
    tag: '隐私',
    q: '书签抓取会暴露什么？',
    a: '抓取会用无头会话访问目标站点，站点能看到你的 IP；应用已禁第三方脚本/请求与常见追踪域，网页预览也改为点击后才加载。'
  },
  {
    tag: '快捷键',
    q: '最常用的快捷键有哪些？',
    a: '⌘/Ctrl+K 命令面板，⌘/Ctrl+, 设置，⌘/Ctrl+1–9 切换模块，空格预览，F2 重命名，Delete 移入回收站。完整列表见 docs/SHORTCUTS.md 或命令面板搜索“快捷键”。'
  }
]

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return faqs
  return faqs.filter((f) => `${f.tag} ${f.q} ${f.a}`.toLowerCase().includes(q))
})

onMounted(async () => {
  try {
    const info = await window.api.system.info()
    userDataPath.value = info.userDataPath
    dbPath.value = info.dbPath
  } catch {
    /* 帮助页不因系统信息失败而空白 */
  }
})

function go(path: string): void {
  void router.push(path)
}
</script>

<template>
  <div class="mx-auto w-full max-w-[820px] px-8 py-10 text-fg-primary">
    <button
      type="button"
      class="mb-5 flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-fg-secondary hover:bg-surface-hover hover:text-fg-primary"
      @click="go('/photos')"
    >
      <AppIcon icon="ic-modal-back" />
      <span>返回素材库</span>
    </button>

    <h1 class="text-xl font-semibold">帮助与快捷键</h1>
    <p class="mt-1 text-sm text-fg-muted">
      先看这里能不能解决；解决不了再到 设置 › 开发者 导出日志反馈。
    </p>

    <div class="mt-5 grid gap-3 sm:grid-cols-3">
      <button
        v-for="item in [
          { title: '5 分钟上手', desc: '导入 → 整理 → 搜索', path: '/photos' },
          { title: '打开设置', desc: 'AI / 存储 / 外观 / 更新', path: '/settings' },
          { title: '检查更新', desc: '稳定版 / 测试版通道', path: '/settings' }
        ]"
        :key="item.title"
        type="button"
        class="rounded-lg border border-line-subtle bg-surface-1 p-3 text-left hover:bg-surface-hover"
        @click="go(item.path)"
      >
        <div class="text-sm font-medium">{{ item.title }}</div>
        <div class="mt-0.5 text-xs text-fg-muted">{{ item.desc }}</div>
      </button>
    </div>

    <div class="mt-6">
      <input
        v-model="query"
        type="search"
        placeholder="搜索问题，如：备份、标签、AI、打不开…"
        class="h-9 w-full rounded-md border border-line-default bg-surface-1 px-3 text-sm focus:border-brand-500 focus:outline-none"
      />
    </div>

    <div class="mt-4 space-y-2">
      <details
        v-for="f in filtered"
        :key="f.q"
        class="group rounded-lg border border-line-subtle bg-surface-1 px-4 py-3"
      >
        <summary class="cursor-pointer list-none text-sm font-medium marker:hidden">
          <span class="mr-2 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted">{{
            f.tag
          }}</span>
          {{ f.q }}
        </summary>
        <p class="mt-2 text-sm leading-relaxed text-fg-secondary">{{ f.a }}</p>
      </details>
      <p v-if="filtered.length === 0" class="py-6 text-center text-sm text-fg-muted">
        没有匹配的问题。试试更短的关键词，或到设置 › 开发者导出日志反馈。
      </p>
    </div>

    <div class="mt-8 rounded-lg border border-line-subtle bg-surface-1 p-4 text-xs text-fg-muted">
      <div class="mb-1 font-medium text-fg-secondary">当前数据位置</div>
      <div class="break-all">数据目录：{{ userDataPath || '读取中…' }}</div>
      <div class="break-all">数据库：{{ dbPath || '读取中…' }}</div>
    </div>
  </div>
</template>
