<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import UButton from './ui/UButton.vue'
import { usePhotoImport } from '../views/photos/composables/usePhotoImport'

/**
 * A-03 首启 3 步向导：
 * 1. 导入第一份素材（也可跳过，空态仍可再进）
 * 2. 建第一个智能文件夹（交给 photos 视图的既有弹窗）
 * 3. AI 可跳过（只在用户主动去配置时打开设置）
 *
 * 状态持久化在主进程 preferences（onboarding:completed），重装/换库不会重复弹。
 */
const emit = defineEmits<{
  finish: []
  createSmart: []
  openAi: []
}>()

const step = ref(1)
const importing = ref(false)
const importHint = ref('')

const { importPaths } = usePhotoImport()

const progress = computed(() => `${step.value} / 3`)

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
    importHint.value = `已导入 ${paths.length} 个文件，下一步建一个智能文件夹试试。`
    step.value = 2
  } catch (error) {
    importHint.value = `导入失败：${(error as Error).message}`
  } finally {
    importing.value = false
  }
}

function skipImport(): void {
  step.value = 2
}

function goAi(): void {
  emit('openAi')
}

function finish(): void {
  emit('finish')
}
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 grid place-items-center bg-black/55 p-6"
      style="z-index: 1120"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div
        class="flex w-[560px] max-w-full flex-col overflow-hidden rounded-2xl border border-line-default bg-surface-1 shadow-2xl"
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
              <p class="mt-0.5 text-[11px] text-fg-muted">三步把散落的素材收成一册</p>
            </div>
          </div>
          <span class="text-[11px] tabular-nums text-fg-muted">{{ progress }}</span>
        </header>

        <div class="px-6 py-5">
          <!-- ── 步骤 1：导入 ── -->
          <section v-if="step === 1">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-[11px] text-brand-600"
                >1</span
              >
              先放进第一份素材
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              图片、视频、音频、字体、PDF、书签都能收。原文件留在你的磁盘上，Leaf
              只记录路径与元数据；也可以选择「复制到库内」。
            </p>
            <div class="mt-4 grid grid-cols-2 gap-2 text-[11px] text-fg-secondary">
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                🔒 本地优先，不上传云端
              </div>
              <div class="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2">
                🗂️ 文件夹 / 标签 / 智能夹三种整理
              </div>
            </div>
            <p v-if="importHint" class="mt-3 text-[11px] leading-relaxed text-fg-muted">
              {{ importHint }}
            </p>
          </section>

          <!-- ── 步骤 2：智能文件夹 ── -->
          <section v-else-if="step === 2">
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-[11px] text-brand-600"
                >2</span
              >
              建第一个智能文件夹
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              智能文件夹按规则自动归集，不用手动拖：新素材入库时会自动出现在符合条件的夹子里。
            </p>
            <ol class="mt-4 space-y-2 text-[11px] leading-relaxed text-fg-secondary">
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
              class="mt-4 rounded-lg border border-dashed border-line-default bg-surface-2 px-3 py-2 text-[11px] text-fg-muted"
            >
              5 分钟整理演示：先导入 → 再打 2 个标签 → 最后用智能夹把「未标签」清空。
            </div>
          </section>

          <!-- ── 步骤 3：AI 可跳过 ── -->
          <section v-else>
            <div class="mb-3 flex items-center gap-2 text-xs font-medium text-fg-primary">
              <span
                class="flex size-5 items-center justify-center rounded-full bg-brand-500/15 text-[11px] text-brand-600"
                >3</span
              >
              AI 是可选增强，不配也能用
            </div>
            <p class="text-xs leading-relaxed text-fg-secondary">
              语义搜图、自动打标、AI 摘要需要本地模型或你自己的 API Key。没配时其余功能不受影响；
              随时可以在「偏好设置 → 内容识别 / AI 助手」打开。
            </p>
            <div class="mt-4 space-y-2 text-[11px] text-fg-secondary">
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
        </div>

        <footer class="flex items-center justify-between border-t border-line-subtle px-6 py-3.5">
          <UButton variant="ghost" size="sm" @click="finish">跳过引导</UButton>
          <div class="flex items-center gap-2">
            <template v-if="step === 1">
              <UButton variant="secondary" size="sm" :loading="importing" @click="pickAndImport">
                导入我的素材
              </UButton>
              <UButton variant="primary" size="sm" @click="skipImport">稍后导入</UButton>
            </template>
            <template v-else-if="step === 2">
              <UButton variant="secondary" size="sm" @click="step = 1">上一步</UButton>
              <UButton variant="primary" size="sm" @click="emit('createSmart')">
                去创建智能文件夹
              </UButton>
            </template>
            <template v-else>
              <UButton variant="secondary" size="sm" @click="goAi">去配置 AI</UButton>
              <UButton variant="primary" size="sm" @click="finish">开始使用</UButton>
            </template>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>
