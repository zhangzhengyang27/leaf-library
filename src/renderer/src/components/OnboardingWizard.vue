<script setup lang="ts">
import { NButton } from 'naive-ui'
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { onboardingNeighbors, onboardingProgress, type OnboardingStep } from './onboardingSteps'
import { useTheme, type Theme } from '../composables/useTheme'
import { usePhotoImport } from '../views/photos/composables/usePhotoImport'

/**
 * A-03 首启欢迎引导（6 步）：
 * 欢迎/主题 → 导入第一份素材 → 整理方式（智能文件夹）→ 浏览器扩展 → AI 可选 → 完成。
 * 状态持久化在主进程 preferences（onboarding:completed），重装/换库不会重复弹；
 * 设置 › 常用 › 外观 提供「重新播放欢迎引导」。
 */
const emit = defineEmits<{
  finish: []
  createSmart: []
  openAi: []
  openExtension: []
}>()

const step = ref<OnboardingStep>('welcome')
const importing = ref(false)
const importHint = ref('')

const { importPaths } = usePhotoImport()
const { theme, setTheme } = useTheme()

const progress = computed(() => onboardingProgress(step.value))
const neighbors = computed(() => onboardingNeighbors(step.value))

const themeOptions: Array<{ id: Theme; label: string; hint: string; swatch: string }> = [
  { id: 'light', label: '浅色', hint: '明亮清爽', swatch: '#f5f5f5' },
  { id: 'dark', label: '深色', hint: '专注沉浸', swatch: '#1d1e21' },
  {
    id: 'auto',
    label: '跟随系统',
    hint: '随系统外观切换',
    swatch: 'linear-gradient(90deg,#f5f5f5 50%,#1d1e21 50%)'
  }
]

function selectTheme(id: Theme): void {
  void setTheme(id)
}

function goPrev(): void {
  if (neighbors.value.prev) step.value = neighbors.value.prev
}

function goNext(): void {
  if (neighbors.value.next) step.value = neighbors.value.next
}

async function pickAndImport(): Promise<void> {
  if (importing.value) return
  importing.value = true
  importHint.value = ''
  try {
    const paths = await window.api.photos.selectFiles()
    if (!paths || paths.length === 0) {
      importHint.value = '没有选择文件，也可以稍后从空态或工具栏导入。'
      return
    }
    await importPaths(paths)
    importHint.value = `已导入 ${paths.length} 个文件，下一步看看怎么整理。`
    step.value = 'organize'
  } catch (error) {
    importHint.value = `导入失败：${(error as Error).message}`
  } finally {
    importing.value = false
  }
}

function skipImport(): void {
  step.value = 'organize'
}

function finish(): void {
  emit('finish')
}
</script>

<template>
  <Teleport to="body">
    <div
      data-test="onboarding-wizard"
      class="fixed inset-0 grid place-items-center bg-black/55 p-6"
      style="z-index: 1120"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div
        class="flex w-[600px] max-w-full flex-col overflow-hidden rounded-2xl border border-line-default bg-surface-1 shadow-2xl"
      >
        <header class="flex items-center justify-between border-b border-line-subtle px-6 py-4">
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-8 items-center justify-center rounded-lg bg-brand-500 text-white shadow-sm"
            >
              <AppIcon icon="ic_photo" :size="17" />
            </span>
            <div>
              <h2 id="onboarding-title" class="text-sm font-semibold text-fg-primary">
                欢迎使用 Leaf
              </h2>
              <p class="mt-0.5 text-2xs text-fg-muted">几步完成初始设置，按你的习惯开始整理素材</p>
            </div>
          </div>
          <div class="flex flex-col items-end gap-1">
            <span class="text-2xs tabular-nums text-fg-muted">
              {{ progress.current }} / {{ progress.total }} · {{ progress.label }}
            </span>
            <div class="flex items-center gap-1" aria-hidden="true">
              <span
                v-for="n in progress.total"
                :key="n"
                class="h-1 rounded-full transition-all duration-fast"
                :class="
                  n === progress.current
                    ? 'w-4 bg-brand-500'
                    : n < progress.current
                      ? 'w-1.5 bg-brand-500/50'
                      : 'w-1.5 bg-surface-hover'
                "
              />
            </div>
          </div>
        </header>

        <div class="px-6 py-5" data-onboarding-step>
          <!-- ── 步骤 1：欢迎与主题 ── -->
          <section v-if="step === 'welcome'" class="text-center">
            <div
              class="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-brand-500/12 text-brand-600"
            >
              <AppIcon icon="ic_photo" :size="28" />
            </div>
            <h3 class="text-base font-semibold text-fg-primary">把散落的素材收成一册</h3>
            <p class="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-fg-secondary">
              Leaf 是本地优先的素材管理工具：图片、视频、音频、字体、PDF、书签与设计文件统一入库，
              由你掌控文件与数据。
            </p>
            <div class="mt-4 grid grid-cols-2 gap-2 text-left text-2xs text-fg-secondary">
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                <p class="font-medium text-fg-primary">🔒 本地优先</p>
                <p class="mt-0.5 text-fg-muted">素材与索引保存在本机，不上传云端</p>
              </div>
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                <p class="font-medium text-fg-primary">🗂️ 统一整理</p>
                <p class="mt-0.5 text-fg-muted">文件夹、标签、智能文件夹与筛选器</p>
              </div>
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                <p class="font-medium text-fg-primary">⚡ 效率工具</p>
                <p class="mt-0.5 text-fg-muted">全局启动器、剪贴板历史、代码片段与番茄钟</p>
              </div>
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                <p class="font-medium text-fg-primary">🧩 可扩展</p>
                <p class="mt-0.5 text-fg-muted">素材插件、启动器插件与 MCP 工具</p>
              </div>
            </div>

            <div class="mt-4 rounded-lg border border-line-subtle bg-surface-2 p-3 text-left">
              <p class="mb-2 text-2xs font-medium text-fg-primary">
                先选一个顺眼的主题（随时可改）
              </p>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="opt in themeOptions"
                  :key="opt.id"
                  type="button"
                  class="flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors duration-fast"
                  :class="
                    theme === opt.id
                      ? 'border-brand-500 bg-brand-500/8'
                      : 'border-line-subtle hover:border-line-strong hover:bg-surface-hover'
                  "
                  :aria-label="`欢迎引导主题：${opt.label}`"
                  :aria-pressed="theme === opt.id"
                  @click="selectTheme(opt.id)"
                >
                  <span
                    class="size-6 shrink-0 rounded border border-line-strong"
                    :style="{ background: opt.swatch }"
                  />
                  <span class="min-w-0">
                    <span class="block text-xs font-medium text-fg-primary">{{ opt.label }}</span>
                    <span class="block truncate text-3xs text-fg-muted">{{ opt.hint }}</span>
                  </span>
                </button>
              </div>
            </div>
          </section>

          <!-- ── 步骤 2：导入 ── -->
          <section v-else-if="step === 'import'">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-2xs text-brand-600"
                >2</span
              >
              先放进第一份素材
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              图片、视频、音频、字体、PDF、书签都能收。原文件留在你的磁盘上，Leaf
              只记录路径与元数据；也可以选择「复制到库内」。
            </p>
            <div class="mt-4 grid grid-cols-2 gap-2 text-2xs text-fg-secondary">
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                🔒 本地优先，不上传云端
              </div>
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                🗂️ 文件夹 / 标签 / 智能夹三种整理
              </div>
            </div>
            <p v-if="importHint" class="mt-3 text-2xs leading-relaxed text-fg-muted">
              {{ importHint }}
            </p>
          </section>

          <!-- ── 步骤 3：整理方式 ── -->
          <section v-else-if="step === 'organize'">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-2xs text-brand-600"
                >3</span
              >
              建第一个智能文件夹
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              智能文件夹按规则自动归集，不用手动拖：新素材入库时会自动出现在符合条件的夹子里。
            </p>
            <ol class="mt-4 space-y-2 text-2xs leading-relaxed text-fg-secondary">
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">①</span>
                选一个条件，例如「类型 = 图片」「颜色接近蓝」「最近 7 天」。
              </li>
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">②</span>
                可叠加多个条件，并选择「任一满足 / 全部满足」。
              </li>
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">③</span>
                保存后它就像普通文件夹一样出现在左栏，点开即筛选。
              </li>
            </ol>
            <div
              class="mt-4 rounded-lg border border-dashed border-line-default bg-surface-2 px-3 py-2 text-2xs text-fg-muted"
            >
              5 分钟整理演示：先导入 → 再打 2 个标签 → 最后用智能夹把「未标签」清空。
            </div>
          </section>

          <!-- ── 步骤 4：浏览器扩展 ── -->
          <section v-else-if="step === 'extension'">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-2xs text-brand-600"
                >4</span
              >
              随手把网页图片收进素材库
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              安装浏览器扩展后，在任意网页右键图片即可收藏到 Leaf；扩展通过本机剪藏服务连接， 只监听
              127.0.0.1，不经过云端。
            </p>
            <ol class="mt-4 space-y-2 text-2xs leading-relaxed text-fg-secondary">
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">①</span>
                打开 Chrome 的
                <code class="rounded bg-surface-hover px-1">chrome://extensions</code>
                ，开启右上角「开发者模式」。
              </li>
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">②</span>
                点击「加载已解压的扩展程序」，选择应用目录下的
                <code class="rounded bg-surface-hover px-1">extension/</code>。
              </li>
              <li class="flex gap-2">
                <span class="mt-0.5 text-brand-600">③</span>
                在「偏好设置 › 剪藏」复制本机 Token 填入扩展即可开始收藏。
              </li>
            </ol>
            <div
              class="mt-4 rounded-lg border border-dashed border-line-default bg-surface-2 px-3 py-2 text-2xs text-fg-muted"
            >
              收藏完成后 Leaf 会刷新素材池并播放提示音，可在「偏好设置 › 通知」里调整。
            </div>
          </section>

          <!-- ── 步骤 5：AI 可跳过 ── -->
          <section v-else-if="step === 'ai'">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-2xs text-brand-600"
                >5</span
              >
              AI 是可选增强，不配也能用
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              语义搜图、自动打标、AI 摘要需要本地模型或你自己的 API Key。没配时其余功能不受影响；
              随时可以在「偏好设置 → 内容识别 / AI 助手」打开。
            </p>
            <div class="mt-4 space-y-2 text-2xs text-fg-secondary">
              <div
                class="flex items-center justify-between rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
              >
                <span>本地语义搜图（Chinese-CLIP）</span>
                <span class="text-fg-muted">首次使用再下载模型</span>
              </div>
              <div
                class="flex items-center justify-between rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
              >
                <span>自动标签 / 文档摘要</span>
                <span class="text-fg-muted">可接自己的 API</span>
              </div>
            </div>
          </section>

          <!-- ── 步骤 6：完成 ── -->
          <section v-else class="text-center">
            <div
              class="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600"
            >
              <AppIcon icon="ic-check" :size="26" />
            </div>
            <h3 class="text-base font-semibold text-fg-primary">准备就绪</h3>
            <p class="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-fg-secondary">
              初始设置已经完成。之后随时可以从工具栏导入、拖放文件，或在偏好设置里调整外观、
              快捷键与通知。
            </p>
            <div class="mx-auto mt-4 grid max-w-md grid-cols-1 gap-2 text-left text-2xs">
              <div
                class="flex items-center justify-between rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
              >
                <span class="text-fg-primary">当前主题</span>
                <span class="text-fg-muted">
                  {{ theme === 'light' ? '浅色' : theme === 'dark' ? '深色' : '跟随系统' }}
                </span>
              </div>
              <div
                class="flex items-center justify-between rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
              >
                <span class="text-fg-primary">整理入口</span>
                <span class="text-fg-muted">左栏文件夹 / 标签 / 智能文件夹</span>
              </div>
              <div
                class="flex items-center justify-between rounded-lg border border-line-subtle bg-surface-2 px-3 py-2"
              >
                <span class="text-fg-primary">更多设置</span>
                <span class="text-fg-muted">偏好设置（外观、快捷键、通知、剪藏）</span>
              </div>
            </div>
          </section>
        </div>

        <footer class="flex items-center justify-between border-t border-line-subtle px-6 py-3.5">
          <NButton quaternary size="small" @click="finish">
            {{ step === 'done' ? '关闭' : '跳过引导' }}
          </NButton>
          <div class="flex items-center gap-2">
            <NButton v-if="neighbors.prev" size="small" @click="goPrev">上一步</NButton>

            <template v-if="step === 'welcome'">
              <NButton type="primary" size="small" @click="goNext">开始设置</NButton>
            </template>
            <template v-else-if="step === 'import'">
              <NButton size="small" :loading="importing" @click="pickAndImport">
                导入我的素材
              </NButton>
              <NButton type="primary" size="small" @click="skipImport">稍后导入</NButton>
            </template>
            <template v-else-if="step === 'organize'">
              <NButton size="small" @click="goNext">稍后整理</NButton>
              <NButton type="primary" size="small" @click="emit('createSmart')">
                去创建智能文件夹
              </NButton>
            </template>
            <template v-else-if="step === 'extension'">
              <NButton size="small" @click="goNext">稍后再说</NButton>
              <NButton type="primary" size="small" @click="emit('openExtension')">
                查看剪藏设置
              </NButton>
            </template>
            <template v-else-if="step === 'ai'">
              <NButton size="small" @click="emit('openAi')">去配置 AI</NButton>
              <NButton type="primary" size="small" @click="goNext">下一步</NButton>
            </template>
            <template v-else>
              <NButton type="primary" size="small" @click="finish">开始使用</NButton>
            </template>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>
