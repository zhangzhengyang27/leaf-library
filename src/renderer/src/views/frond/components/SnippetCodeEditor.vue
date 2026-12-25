<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CodeMirror from 'codemirror'
import 'codemirror/lib/codemirror.css'
import 'codemirror/addon/display/placeholder'
import 'codemirror/addon/edit/closebrackets'
import 'codemirror/addon/edit/matchbrackets'
import 'codemirror/addon/selection/active-line'
import 'codemirror/addon/mode/simple'
import 'codemirror/mode/javascript/javascript'
import 'codemirror/mode/python/python'
import 'codemirror/mode/htmlmixed/htmlmixed'
import 'codemirror/mode/css/css'
import 'codemirror/mode/xml/xml'
import 'codemirror/mode/markdown/markdown'
import 'codemirror/mode/sql/sql'
import 'codemirror/mode/shell/shell'
import 'codemirror/mode/go/go'
import 'codemirror/mode/rust/rust'
import { snippetCodeMirrorMode } from '../snippetEditorLanguage'

const props = withDefaults(
  defineProps<{
    modelValue: string
    language?: string
    placeholder?: string
  }>(),
  {
    language: 'plaintext',
    placeholder: '片段内容'
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const host = ref<HTMLDivElement | null>(null)
let editor: CodeMirror.Editor | null = null
let syncing = false
let refreshTimer: ReturnType<typeof setTimeout> | undefined

function refreshEditor(): void {
  editor?.refresh()
}

function handleEditorChange(): void {
  if (syncing || !editor) return
  emit('update:modelValue', editor.getValue())
}

function modeOf(language: string | undefined): string {
  return snippetCodeMirrorMode(language) ?? 'text/plain'
}

onMounted(() => {
  if (!host.value) return
  editor = CodeMirror(host.value, {
    value: props.modelValue,
    mode: modeOf(props.language),
    lineNumbers: true,
    lineWrapping: true,
    indentUnit: 2,
    tabSize: 2,
    indentWithTabs: false,
    matchBrackets: true,
    autoCloseBrackets: true,
    styleActiveLine: true,
    spellcheck: false,
    placeholder: props.placeholder,
    viewportMargin: 30
  })
  editor.on('change', handleEditorChange)
  // 弹窗挂载/字体加载完成前 CodeMirror 量到的行号槽宽度可能偏小，行号会压到代码上；
  // 在下一帧、字体就绪与入场过渡结束后各刷新一次重算 gutter 偏移。
  requestAnimationFrame(refreshEditor)
  void document.fonts?.ready.then(refreshEditor)
  refreshTimer = setTimeout(refreshEditor, 260)
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor || value === editor.getValue()) return
    const cursor = editor.getCursor()
    syncing = true
    editor.setValue(value ?? '')
    editor.setCursor(cursor)
    syncing = false
  }
)

watch(
  () => props.language,
  (language) => {
    editor?.setOption('mode', modeOf(language))
  }
)

watch(
  () => props.placeholder,
  (placeholder) => {
    editor?.setOption('placeholder', placeholder)
  }
)

onBeforeUnmount(() => {
  if (refreshTimer) clearTimeout(refreshTimer)
  if (!editor) return
  editor.off('change', handleEditorChange)
  editor = null
})
</script>

<template>
  <div class="snippet-code-editor" data-testid="snippet-code-editor">
    <div ref="host" class="snippet-code-editor-host" />
  </div>
</template>

<style>
.snippet-code-editor {
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--surface-1);
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.snippet-code-editor:focus-within {
  border-color: color-mix(in srgb, var(--brand-500) 55%, var(--border-subtle));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand-500) 16%, transparent);
}

.snippet-code-editor .CodeMirror {
  height: auto;
  min-height: 132px;
  max-height: 320px;
  padding: 4px 0;
  background: var(--surface-1);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.55;
}

.snippet-code-editor .CodeMirror-scroll {
  min-height: 132px;
  max-height: 320px;
}

.snippet-code-editor .CodeMirror-gutters {
  border-right: 1px solid var(--border-subtle);
  background: color-mix(in srgb, var(--text-muted) 5%, var(--surface-1));
}

.snippet-code-editor .CodeMirror-linenumber {
  color: var(--text-muted);
}

.snippet-code-editor .CodeMirror-cursor {
  border-left: 2px solid var(--brand-500);
}

.snippet-code-editor .CodeMirror-selected,
.snippet-code-editor .CodeMirror-focused .CodeMirror-selected {
  background: color-mix(in srgb, var(--brand-500) 22%, transparent);
}

.snippet-code-editor .CodeMirror-activeline-background {
  background: color-mix(in srgb, var(--text-muted) 5%, transparent);
}

.snippet-code-editor .CodeMirror-matchingbracket {
  border-bottom: 1px solid var(--brand-500);
  background: color-mix(in srgb, var(--brand-500) 18%, transparent);
  color: inherit !important;
}

.snippet-code-editor .CodeMirror-placeholder {
  color: var(--text-muted);
}

.snippet-code-editor .cm-keyword,
.snippet-code-editor .cm-tag,
.snippet-code-editor .cm-property {
  color: var(--brand-600);
}

.snippet-code-editor .cm-def,
.snippet-code-editor .cm-variable-2,
.snippet-code-editor .cm-builtin {
  color: var(--text-brand);
}

.snippet-code-editor .cm-string,
.snippet-code-editor .cm-string-2 {
  color: var(--text-success);
}

.snippet-code-editor .cm-number,
.snippet-code-editor .cm-atom {
  color: var(--color-warning);
}

.snippet-code-editor .cm-comment,
.snippet-code-editor .cm-meta {
  color: var(--text-muted);
  font-style: italic;
}

.snippet-code-editor .cm-attribute,
.snippet-code-editor .cm-qualifier {
  color: var(--text-primary);
  font-weight: 600;
}
</style>
