/** 欢迎引导步骤顺序（首启 6 步：欢迎/主题 → 导入 → 整理 → 扩展 → AI → 完成） */
export const ONBOARDING_STEPS = [
  'welcome',
  'import',
  'organize',
  'extension',
  'ai',
  'done'
] as const

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]

export interface OnboardingProgress {
  /** 从 1 开始，便于直接展示 */
  current: number
  total: number
  label: string
}

const STEP_LABELS: Record<OnboardingStep, string> = {
  welcome: '欢迎',
  import: '导入素材',
  organize: '整理方式',
  extension: '浏览器扩展',
  ai: 'AI 增强',
  done: '准备就绪'
}

export function onboardingProgress(step: OnboardingStep): OnboardingProgress {
  return {
    current: ONBOARDING_STEPS.indexOf(step) + 1,
    total: ONBOARDING_STEPS.length,
    label: STEP_LABELS[step]
  }
}

export function isFirstOnboardingStep(step: OnboardingStep): boolean {
  return step === ONBOARDING_STEPS[0]
}

export function isLastOnboardingStep(step: OnboardingStep): boolean {
  return step === ONBOARDING_STEPS[ONBOARDING_STEPS.length - 1]
}

export function onboardingNeighbors(step: OnboardingStep): {
  prev: OnboardingStep | null
  next: OnboardingStep | null
} {
  const idx = ONBOARDING_STEPS.indexOf(step)
  return {
    prev: idx > 0 ? ONBOARDING_STEPS[idx - 1] : null,
    next: idx >= 0 && idx < ONBOARDING_STEPS.length - 1 ? ONBOARDING_STEPS[idx + 1] : null
  }
}
