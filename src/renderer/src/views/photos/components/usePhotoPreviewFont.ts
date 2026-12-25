/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { ref, computed, watch, type ComputedRef } from 'vue'
import { encodeMediaPath } from '@renderer/utils/mediaPath'
import { getInstalledFontFamilies, isFamilyInstalled } from '@renderer/utils/installedFonts'
import type { Photo } from '../../../types/photo'

export function usePhotoPreviewFont(ctx: {
  props: { photo: Photo | null }
  isFontAsset: ComputedRef<boolean>
}) {
  const { props, isFontAsset } = ctx
  // —— ⑤（Eagle 4.0）：字形表缺字检测（主进程 fontkit cmap） ——

  const glyphGridOpen = ref(false)
  const glyphScanning = ref(false)
  const glyphScanError = ref('')
  /** ASCII 可打印区 + CJK 统一表意文字前 2000 字抽样 */
  const glyphChars = ref<string[]>([])
  const glyphMissingSet = ref<Set<number>>(new Set())
  const glyphMissingCount = computed(() => glyphMissingSet.value.size)

  function buildGlyphChars(): string[] {
    const out: string[] = []
    for (let c = 0x20; c <= 0x7e; c++) out.push(String.fromCodePoint(c))
    for (let c = 0x4e00; c < 0x4e00 + 2000; c++) out.push(String.fromCodePoint(c))
    return out
  }

  function toggleGlyphGrid(): void {
    glyphGridOpen.value = !glyphGridOpen.value
    if (glyphGridOpen.value && glyphChars.value.length === 0) {
      glyphChars.value = buildGlyphChars()
      void scanMissingGlyphs()
    }
  }

  /** 缺字判定走主进程 fontkit 的 cmap：canvas 逐字绘制测不出来（见 fontGlyphs 注释） */
  async function scanMissingGlyphs(): Promise<void> {
    const p = props.photo
    if (!p) return
    glyphScanning.value = true
    glyphScanError.value = ''
    glyphMissingSet.value = new Set()
    try {
      const chars = glyphChars.value
      const codePoints = chars.map((ch) => ch.codePointAt(0) ?? 0)
      const res = await window.api.photos.fontGlyphs(p.filePath, codePoints)
      // await 期间可能已切换素材：过期结果不得写进当前网格
      if (props.photo?.id !== p.id) return
      if (!res.ok) {
        glyphScanError.value = res.error
        return
      }
      const missing = new Set(res.missing)
      const hit = new Set<number>()
      codePoints.forEach((cp, i) => {
        if (missing.has(cp)) hit.add(i)
      })
      glyphMissingSet.value = hit
    } catch (err) {
      glyphScanError.value = (err as Error).message || '字形检测失败'
    } finally {
      glyphScanning.value = false
    }
  }

  const fontSampleStyle = ref<Record<string, string>>({})
  const fontRealName = ref<string | null>(null)
  /** F-06：可变字体轴（wght/wdth 等），非可变字体为空 */
  interface FontAxis {
    tag: string
    name: string
    min: number
    default: number
    max: number
  }
  const fontAxes = ref<FontAxis[]>([])
  const fontAxisValues = ref<Record<string, number>>({})
  const fontVariationSettings = computed(() =>
    fontAxes.value.length
      ? fontAxes.value
          .map((axis) => `"${axis.tag}" ${fontAxisValues.value[axis.tag] ?? axis.default}`)
          .join(', ')
      : ''
  )
  const fontSampleFullStyle = computed<Record<string, string>>(() => ({
    ...fontSampleStyle.value,
    ...(fontVariationSettings.value ? { fontVariationSettings: fontVariationSettings.value } : {})
  }))
  /** F-05：null=检测中/无法判断，true/false=与系统字体库比对结果 */
  const fontInstalled = ref<boolean | null>(null)
  // F-06：样张自定义；字号/字重只影响主样张，字形表保持 15px 网格
  const FONT_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const
  const FONT_SAMPLE_PRESETS = [
    { label: '中文', text: '永远相信美好的事情即将发生' },
    { label: 'English', text: 'The quick brown fox jumps over the lazy dog.' },
    { label: '日本語', text: 'いろはにほへと ちりぬるを 色は匂へど' },
    { label: '한국어', text: '다람쥐 헌 쳇바퀴에 타고파' },
    { label: '符号', text: 'AaBbCc 0123 !@#$%&*()[]{}<>/\\|' }
  ] as const
  const fontSampleText = ref('AaBbCc 0123 永远相信美好的事情即将发生')
  const fontSampleSize = ref(48)
  const fontWeight = ref(500)
  const fontPreviewStyle = computed<Record<string, string>>(() => ({
    ...fontSampleFullStyle.value,
    fontSize: `${fontSampleSize.value}px`,
    fontWeight: String(fontWeight.value)
  }))

  function resetFontSample(): void {
    fontSampleText.value = 'AaBbCc 0123 永远相信美好的事情即将发生'
    fontSampleSize.value = 48
    fontWeight.value = 500
  }
  let lastFontFamily = ''

  // 监听 photo id + 是否字体（审查修复：原只监听布尔值，两字体间切换不触发、样张错串）
  watch(
    [isFontAsset, () => props.photo?.id],
    async ([isFont]) => {
      const photoIdAtStart = props.photo?.id
      // 审查修复：字形表结果按字体隔离——切换素材时重置，防止残留上一个字体的缺字集
      glyphGridOpen.value = false
      glyphChars.value = []
      glyphMissingSet.value = new Set()
      glyphScanError.value = ''
      fontAxes.value = []
      fontAxisValues.value = {}
      // 先释放上一个字体，避免 document.fonts 无限增长（审查修复：按 lastFamily 清理）
      if (lastFontFamily) {
        for (const f of Array.from(document.fonts)) {
          if (f.family === lastFontFamily) document.fonts.delete(f)
        }
        lastFontFamily = ''
      }
      if (!isFont || !props.photo) {
        fontSampleStyle.value = {}
        fontRealName.value = null
        fontInstalled.value = null
        return
      }
      // 真实字体名（fontkit）+ 系统安装态（F-05，主进程扫描结果缓存）
      fontInstalled.value = null
      const fontPhotoId = props.photo.id
      const fontPath = props.photo.filePath
      void (async () => {
        try {
          const info = await window.api.photos.fontInfo(fontPath)
          if (props.photo?.id !== fontPhotoId) return
          fontRealName.value =
            info?.subfamilyName && !/^regular$/i.test(info.subfamilyName)
              ? `${info.familyName} ${info.subfamilyName}`
              : (info?.familyName ?? null)
          fontAxes.value = info?.variationAxes ?? []
          fontAxisValues.value = Object.fromEntries(
            fontAxes.value.map((axis) => [axis.tag, axis.default])
          )
          if (!info?.familyName) return
          const families = await getInstalledFontFamilies()
          if (props.photo?.id !== fontPhotoId) return
          fontInstalled.value = isFamilyInstalled(families, info.familyName)
        } catch {
          if (props.photo?.id === fontPhotoId) fontInstalled.value = null
        }
      })()
      const url = `rawfile://${encodeMediaPath(props.photo.filePath)}`
      const family = `leaf-font-${props.photo.id}`
      try {
        const face = new FontFace(family, `url("${url}")`)
        await face.load()
        // await 期间可能已切换素材：过期结果直接丢弃（审查 P3-54），
        // 否则样张串字体且 lastFontFamily 指向旧字体造成泄漏
        if (props.photo?.id !== photoIdAtStart) {
          document.fonts.delete(face)
          return
        }
        document.fonts.add(face)
        lastFontFamily = family
        fontSampleStyle.value = { fontFamily: `"${family}", serif` }
      } catch (err) {
        console.error('字体加载失败:', err)
        fontSampleStyle.value = {}
      }
    },
    { immediate: true }
  )

  /** F-06：把所有可变轴恢复到字体默认值 */
  function resetFontAxes(): void {
    fontAxisValues.value = Object.fromEntries(
      fontAxes.value.map((axis) => [axis.tag, axis.default])
    )
  }

  /** F-05：未安装时打开字体文件，交给系统字体查看器/安装器 */
  async function installFont(): Promise<void> {
    if (!props.photo) return
    await window.api.system.openPath(props.photo.filePath)
  }
  return {
    glyphGridOpen,
    glyphScanning,
    glyphScanError,
    glyphChars,
    glyphMissingCount,
    glyphMissingSet,
    toggleGlyphGrid,
    fontSampleStyle,
    fontSampleFullStyle,
    fontRealName,
    fontAxes,
    fontAxisValues,
    fontInstalled,
    FONT_WEIGHTS,
    FONT_SAMPLE_PRESETS,
    fontSampleText,
    fontSampleSize,
    fontWeight,
    fontPreviewStyle,
    resetFontSample,
    resetFontAxes,
    installFont
  }
}
