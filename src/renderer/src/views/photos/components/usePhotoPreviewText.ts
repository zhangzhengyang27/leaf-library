/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ref, computed, watch, onMounted } from 'vue'
import { isOfficeDocAsset, isTextualAsset } from '@shared/assetVisuals'
import { isModel3DPreviewFile } from '@shared/model3d'
import { highlightCodeFile, type CodeHighlight } from '@renderer/utils/codePreview'
import { usePluginRegistry } from '@renderer/composables/usePluginRegistry'
import { encodeMediaPath } from '@renderer/utils/mediaPath'
import { renderMarkdown } from '@renderer/utils/markdownPreview'

export function usePhotoPreviewText(ctx: Record<string, any>) {
  const { props, fileExt } = ctx
  // —— F4：文本 / Markdown / HTML 预览（kind='text'） ——
  /** 判文本看扩展名而不是只看 kind：Eagle 导入与早期入库的 .txt 落库时 kind 是 'file'，
   *  只看 kind 会让它们掉进「该类型暂不支持预览」兜底卡（hasTextSignal 同一口径） */
  const isTextAsset = computed((): boolean => !!props.photo && isTextualAsset(props.photo))
  const isMarkdown = computed(() => ['md', 'markdown'].includes(fileExt.value))
  const isHtmlDoc = computed(() => ['html', 'htm'].includes(fileExt.value))
  /** F-03：PDF 走自己的 pdfjs 分支，其余 Office 文档走 officeparser HTML 预览 */
  const isOfficeAsset = computed(() => !!props.photo && isOfficeDocAsset(props.photo))
  /** 3D 模型内置预览（glb/gltf/obj/stl/ply/3mf/3ds，three.js 懒加载） */
  const isModel3DAsset = computed(() => !!props.photo && isModel3DPreviewFile(props.photo.fileName))
  const textContent = ref<string | null>(null)
  const textTooLarge = ref(false)

  /** sandbox iframe 里相对路径资源（图片/样式）默认无法解析：
   *  注入 <base href="rawfile://素材所在目录/">，子资源经协议逐文件校验加载
   *  （同目录兄弟文件已入库时可用）；HTML 自带 <base> 时尊重原值不注入 */
  const htmlPreviewContent = computed((): string | undefined => {
    const raw = textContent.value
    if (!isHtmlDoc.value || !raw || !props.photo) return undefined
    if (/<base[\s>]/i.test(raw)) return raw
    const dir = props.photo.filePath.replace(/[\\/][^\\/]*$/, '/')
    const baseTag = `<base href="rawfile://${encodeMediaPath(dir)}">`
    if (/<head[^>]*>/i.test(raw)) return raw.replace(/<head[^>]*>/i, (m) => `${m}${baseTag}`)
    return baseTag + raw
  })

  /** md 渲染：解析 + 高亮 + 清洗都在 utils/markdownPreview 里（清洗必须是最后一道闸，
   *  剪藏/下载来的 .md 属不可信输入）。这里只补一步相对图片改写。 */
  const renderedMarkdown = computed(() => {
    if (!isMarkdown.value || !textContent.value) return ''
    return rewriteMdRelativeSrc(renderMarkdown(textContent.value))
  })

  /**
   * Markdown 里的相对图片（`![](img.png)`）在应用文档下会解析到 out/renderer/ 而 404
   * （真机表现为 REQFAIL file:///…/out/renderer/ok.png）。按素材所在目录改写成
   * rawfile://，仍由协议侧的「必须是已入库素材」把关。
   * 刻意放在 sanitize 之后改写：不必为 rawfile: 放宽 img 的 scheme allowlist，
   * 清洗面保持原样。
   */
  function rewriteMdRelativeSrc(html: string): string {
    const p = props.photo
    if (!p) return html
    const dir = p.filePath.replace(/[\\/][^\\/]*$/, '/')
    return html.replace(/(<img[^>]*\ssrc=")([^"]+)(")/gi, (m, head, src, tail) => {
      // 绝对 URL / scheme / 协议相对 / 根路径 / 锚点都不动
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(src)) return m
      return `${head}rawfile://${encodeMediaPath(dir + src)}${tail}`
    })
  }

  /**
   * 代码文件整片着色（库里 4,206 条代码/数据文本原先是纯文本）。
   * 认不出语言的、以及超 HIGHLIGHT_MAX_CHARS 的，返回的都是转义过的原文，
   * 所以模板可以无条件 v-html——见 utils/codePreview.ts 的三条约束。
   */
  const renderedCode = computed((): CodeHighlight => {
    const raw = textContent.value
    if (raw === null || !props.photo) return { html: '', language: null }
    return highlightCodeFile(props.photo.fileName, raw)
  })

  watch(
    [() => props.photo?.id, isTextAsset],
    async ([photoId, isText]) => {
      textContent.value = null
      textTooLarge.value = false
      if (!photoId || !isText) return
      const p = props.photo
      if (!p) return
      const res = await window.api.photos
        .readTextFile(p.filePath)
        .catch(() => ({ ok: false as const, error: 'read failed' }))
      if (!res.ok) {
        if (res.error === 'file too large') textTooLarge.value = true
        return
      }
      if (props.photo?.id === photoId) textContent.value = res.content
    },
    { immediate: true }
  )

  // —— 阶段 5.1：格式预览插件扩展点（category=format，按扩展名匹配） ——
  // P1（D-025）：改读 usePluginRegistry 的 enabled 视图——禁用插件即时退出格式匹配
  const { enabledPlugins: registryEnabled, reload: reloadRegistry } = usePluginRegistry()
  const formatPlugins = computed(() => registryEnabled.value)
  const textPreview = ref<{ fileName: string; ext: string; content: string } | null>(null)

  const formatPlugin = computed(
    () =>
      formatPlugins.value.find(
        (p) => p.category === 'format' && p.formats.includes(fileExt.value)
      ) ?? null
  )

  // 插件声明该格式时读取文本内容注入沙箱；读取失败/非文本 → 交给兜底卡片
  watch(
    [() => props.photo?.id, formatPlugin],
    async ([photoId, plugin]) => {
      textPreview.value = null
      if (!photoId || !plugin) return
      const p = props.photo
      if (!p) return
      const res = await window.api.photos
        .readTextFile(p.filePath)
        .catch(() => ({ ok: false as const, error: 'read failed' }))
      if (res.ok && props.photo?.id === photoId) {
        textPreview.value = { fileName: p.fileName, ext: fileExt.value, content: res.content }
      }
    },
    { immediate: true }
  )

  onMounted(() => void reloadRegistry())
  return {
    isTextAsset,
    isMarkdown,
    isHtmlDoc,
    isOfficeAsset,
    isModel3DAsset,
    textContent,
    textTooLarge,
    htmlPreviewContent,
    renderedMarkdown,
    rewriteMdRelativeSrc,
    renderedCode,
    formatPlugins,
    textPreview,
    formatPlugin
  }
}
