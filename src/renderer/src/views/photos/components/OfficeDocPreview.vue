<script setup lang="ts">
/**
 * F-03 · Office 可视预览容器。
 *
 * 主进程把 docx/xlsx/pptx/odt/ods/odp/rtf/epub 转成无脚本 HTML 并做白名单清洗；
 * 这里只负责懒加载、失败提示与沙箱展示。iframe 用 sandbox=""（连脚本都不给），
 * 即使清洗漏了标签也没有执行面。
 */
import { ref, watch } from 'vue'
import type { Photo } from '../../../types/photo'

const props = defineProps<{ photo: Photo }>()

const html = ref('')
const error = ref('')
const warnings = ref<string[]>([])
const loading = ref(false)
let requestSeq = 0

const FRAME_STYLE = `
  :root { color-scheme: light; }
  body {
    margin: 0; padding: 24px 28px;
    font: 14px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    color: #1f2937; background: #fff; word-break: break-word;
  }
  h1,h2,h3,h4,h5,h6 { line-height: 1.3; margin: 1.2em 0 .5em; }
  h1 { font-size: 24px } h2 { font-size: 20px } h3 { font-size: 17px }
  p { margin: .6em 0 }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 12px; }
  th, td { border: 1px solid #e5e7eb; padding: 6px 8px; vertical-align: top; }
  th { background: #f8fafc; font-weight: 600; }
  img { max-width: 100%; height: auto; }
  pre { background: #f6f8fa; padding: 12px; overflow: auto; border-radius: 6px; }
  blockquote { margin: .8em 0; padding-left: 12px; border-left: 3px solid #d1d5db; color: #4b5563; }
`

function documentOf(fragment: string): string {
  const csp =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; " +
    "connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${FRAME_STYLE}</style></head><body>${fragment}</body></html>`
}

async function load(): Promise<void> {
  const id = props.photo.id
  const seq = ++requestSeq
  html.value = ''
  error.value = ''
  warnings.value = []
  loading.value = true
  try {
    const res = await window.api.photos.officePreview(id)
    if (seq !== requestSeq) return
    if (res.ok) {
      html.value = documentOf(res.html)
      warnings.value = res.warnings
    } else {
      error.value = res.error
    }
  } catch (err) {
    if (seq === requestSeq) error.value = (err as Error).message
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(() => props.photo.id, load, { immediate: true })
</script>

<template>
  <div class="flex h-full w-full max-w-5xl flex-col gap-2">
    <div class="flex items-center justify-between text-xs text-gray-400">
      <span class="truncate">{{ photo.fileName }}</span>
      <span class="shrink-0">Office 预览</span>
    </div>
    <p v-if="loading" class="py-10 text-center text-sm text-gray-400">正在解析文档…</p>
    <div v-else-if="error" class="flex flex-col items-center gap-2 py-10 text-center">
      <p class="text-sm text-amber-300">{{ error }}</p>
      <p class="text-xs text-gray-500">可右键用系统应用打开原文件</p>
    </div>
    <template v-else>
      <p v-for="w in warnings" :key="w" class="text-xs text-amber-300">{{ w }}</p>
      <iframe
        sandbox=""
        :srcdoc="html"
        class="min-h-0 flex-1 rounded-lg border-0 bg-white"
        title="Office 文档预览"
      />
    </template>
  </div>
</template>
