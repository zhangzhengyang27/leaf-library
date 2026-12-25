/**
 * Tailwind theme 扩展 · 把 token 体系接进来
 *
 * 设计原则（docs/DESIGN_TOKENS.md §8）：
 * - colors 走 var(--*)：暗色主题切换时自动跟随
 * - spacing / radius / shadow 走 var(--*)：保持单一来源
 *
 * 命名约定（v4 · macOS Native）：
 * - brand-{50..900}   —— Brand 主色（Tech Blue，macOS System Blue 基准）
 * - accent-{500,600}  —— 关键 CTA 强调色（v4 起收敛为 brand 别名）
 * - gray-{50..950}    —— 冷调中性灰（同时暗色主题会重定义同名 var）
 * - surface-{0..3}    —— 表面分层（画布/面板/浮卡/模态）+ hover/active/inverse
 * - line-{subtle,default,strong} —— hairline 描边层级
 * - fg-{primary..muted,inverse,brand} —— 文本层级
 * - glass-{bg,bg-strong,border,highlight} —— 毛玻璃材质浮层
 * - overlay           —— 模态遮罩
 * - 语义色 success / warning / danger / info 直接暴露（HIG System Colors）
 */

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{vue,js,ts,jsx,tsx}'],
  darkMode: 'class',
  // D-034：Naive UI 样式在运行时注入 <head> 末尾，与 Tailwind 同特异度时会盖掉工具类。
  // 开启 important 让现有 Tailwind 类（尺寸/配色/圆角）继续生效，迁到 NButton/NInput 后视觉与布局不漂移；
  // Naive 的弹层/默认外观不受影响。
  important: true,
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'var(--brand-50)',
          100: 'var(--brand-100)',
          200: 'var(--brand-200)',
          300: 'var(--brand-300)',
          400: 'var(--brand-400)',
          500: 'var(--brand-500)',
          600: 'var(--brand-600)',
          700: 'var(--brand-700)',
          900: 'var(--brand-900)'
        },
        // 主操作实心色（文字/底色对比度由 tokens.css 保证 AA）
        primary: {
          DEFAULT: 'var(--primary-bg)',
          hover: 'var(--primary-bg-hover)',
          active: 'var(--primary-bg-active)',
          fg: 'var(--primary-fg)'
        },
        accent: {
          500: 'var(--accent-500)',
          600: 'var(--accent-600)'
        },
        gray: {
          50: 'var(--gray-50)',
          100: 'var(--gray-100)',
          200: 'var(--gray-200)',
          300: 'var(--gray-300)',
          400: 'var(--gray-400)',
          500: 'var(--gray-500)',
          600: 'var(--gray-600)',
          700: 'var(--gray-700)',
          800: 'var(--gray-800)',
          900: 'var(--gray-900)',
          950: 'var(--gray-950)'
        },
        // v2 · 表面分层
        surface: {
          0: 'var(--surface-0)',
          1: 'var(--surface-1)',
          2: 'var(--surface-2)',
          3: 'var(--surface-3)',
          hover: 'var(--surface-hover)',
          active: 'var(--surface-active)',
          inverse: 'var(--surface-inverse)'
        },
        // v2 · 描边层级（用法：border-line-subtle / border-line-default）
        line: {
          subtle: 'var(--border-subtle)',
          default: 'var(--border-default)',
          strong: 'var(--border-strong)'
        },
        // v2 · 文本层级（用法：text-fg-primary / text-fg-secondary）
        fg: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          tertiary: 'var(--text-tertiary)',
          muted: 'var(--text-muted)',
          inverse: 'var(--text-inverse)',
          brand: 'var(--text-brand)',
          danger: 'var(--text-danger)',
          success: 'var(--text-success)'
        },
        // v2 · 玻璃拟态
        glass: {
          bg: 'var(--glass-bg)',
          'bg-strong': 'var(--glass-bg-strong)',
          border: 'var(--glass-border)',
          highlight: 'var(--glass-highlight)'
        },
        overlay: 'var(--overlay-bg)',
        success: 'var(--color-success)',
        warning: 'var(--color-warning)',
        danger: 'var(--color-danger)',
        info: 'var(--color-info)'
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': '1.5rem',
        full: '9999px'
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)']
      },
      fontSize: {
        // 密集界面字号（D-034 收敛任意值；排版下限 ≥11px，3xs 同步提到 11px）
        '2xs': ['11px'],
        '3xs': ['11px'],
        'headline-lg': [
          '32px',
          { lineHeight: '40px', letterSpacing: '-0.02em', fontWeight: '600' }
        ],
        'headline-md': ['24px', { lineHeight: '32px', fontWeight: '600' }],
        'body-lg': ['18px', { lineHeight: '28px', fontWeight: '400' }],
        'body-md': ['16px', { lineHeight: '24px', fontWeight: '400' }],
        'label-md': ['14px', { lineHeight: '20px', letterSpacing: '0.02em', fontWeight: '500' }],
        'label-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.05em', fontWeight: '500' }]
      },
      boxShadow: {
        xs: 'var(--shadow-xs)',
        sm: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
        glow: 'var(--shadow-glow)',
        'ring-focus': 'var(--shadow-ring-focus)',
        'ring-danger': 'var(--shadow-ring-danger)'
      },
      transitionTimingFunction: {
        leaf: 'cubic-bezier(0.16, 1, 0.3, 1)'
      },
      transitionDuration: {
        instant: '40ms',
        fast: '80ms',
        normal: '160ms',
        slow: '280ms',
        spring: '360ms'
      }
    }
  },
  plugins: []
}
