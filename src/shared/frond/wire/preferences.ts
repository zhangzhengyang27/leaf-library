/**
 * IPC 线格式：偏好 / 主题（N6 第一阶段，2026-12-03）
 *
 * 依赖方向：main → shared。
 */

export interface EditorSettings {
  fontSize: number
  fontFamily: string
  wrap: boolean
  tabSize: number
  matchBrackets: boolean
  highlightLine: boolean
  semi: boolean
  singleQuote: boolean
  trailingComma: 'none' | 'es5' | 'all'
}

export interface Preferences {
  editor: EditorSettings
  theme: 'light' | 'dark' | 'auto'
  onboardingCompleted: boolean
  favoriteModules: string[]
}

export interface UserThemeRejection {
  file: string
  error: string
}
