import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef, type Ref } from 'vue'
import {
  darkTheme,
  dateEnUS,
  dateJaJP,
  dateZhCN,
  dateZhTW,
  enUS,
  jaJP,
  zhCN,
  zhTW,
  type GlobalTheme,
  type GlobalThemeOverrides,
  type NDateLocale,
  type NLocale
} from 'naive-ui'
import { currentLocale, type LocaleCode } from '../i18n'

/**
 * Naive UI 全局主题 / 语言桥（D-034）
 *
 * - 主题：跟随 useTheme() 挂在 html 上的 .dark 类（MutationObserver 订阅），
 *   暗色返回 naive 的 darkTheme，亮色返回 null（naive 默认亮色）。
 * - 主色：只映射品牌主色三态到 tokens.css 的 brand 值，其余组件表面/圆角使用库默认外观。
 *   naive 的主题系统会在 JS 里对颜色做派生计算，因此这里必须传字面量 hex，不能传 var(--*)。
 * - 语言：跟随 vue-i18n 的当前 locale（zh-CN / zh-TW / en / ja）。
 */
const NAIVE_LOCALES: Record<LocaleCode, { locale: NLocale; dateLocale: NDateLocale }> = {
  'zh-CN': { locale: zhCN, dateLocale: dateZhCN },
  'zh-TW': { locale: zhTW, dateLocale: dateZhTW },
  en: { locale: enUS, dateLocale: dateEnUS },
  ja: { locale: jaJP, dateLocale: dateJaJP }
}

/** tokens.css 的 brand-400/500/600（亮色与暗色实测值，见 styles/tokens.css） */
const BRAND_LIGHT = { primary: '#3297ff', hover: '#5cabff', pressed: '#0064d2' }
const BRAND_DARK = { primary: '#3297ff', hover: '#5cabff', pressed: '#63aeff' }

function buildOverrides(isDark: boolean): GlobalThemeOverrides {
  const brand = isDark ? BRAND_DARK : BRAND_LIGHT
  return {
    common: {
      primaryColor: brand.primary,
      primaryColorHover: brand.hover,
      primaryColorPressed: brand.pressed,
      primaryColorSuppl: brand.hover,
      // 与 tokens.css 的全局字体栈保持一致（Lato / PingFang / Microsoft YaHei），
      // 不覆盖时 Naive 组件会退回库默认 system-ui 字体栈，与页面文字不一致。
      fontFamily: 'var(--font-sans)',
      fontFamilyMono: 'var(--font-mono)'
    }
  }
}

export function useNaiveTheme(): {
  isDark: Ref<boolean>
  theme: ComputedRef<GlobalTheme | null>
  themeOverrides: ComputedRef<GlobalThemeOverrides>
  locale: ComputedRef<NLocale>
  dateLocale: ComputedRef<NDateLocale>
} {
  const isDark = ref(
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  )
  let observer: MutationObserver | null = null

  onMounted(() => {
    observer = new MutationObserver(() => {
      isDark.value = document.documentElement.classList.contains('dark')
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  })
  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  const theme = computed<GlobalTheme | null>(() => (isDark.value ? darkTheme : null))
  const themeOverrides = computed(() => buildOverrides(isDark.value))
  const locale = computed(() =>
    (NAIVE_LOCALES[currentLocale()] ?? NAIVE_LOCALES['zh-CN']).locale
  )
  const dateLocale = computed(() =>
    (NAIVE_LOCALES[currentLocale()] ?? NAIVE_LOCALES['zh-CN']).dateLocale
  )

  return { isDark, theme, themeOverrides, locale, dateLocale }
}