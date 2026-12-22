import { describe, expect, it } from 'vitest'
import {
  ONBOARDING_STEPS,
  isFirstOnboardingStep,
  isLastOnboardingStep,
  onboardingNeighbors,
  onboardingProgress
} from '../onboardingSteps'

describe('onboardingSteps', () => {
  it('六步顺序固定且首尾标记正确', () => {
    expect(ONBOARDING_STEPS).toEqual(['welcome', 'import', 'organize', 'extension', 'ai', 'done'])
    expect(isFirstOnboardingStep('welcome')).toBe(true)
    expect(isFirstOnboardingStep('import')).toBe(false)
    expect(isLastOnboardingStep('done')).toBe(true)
    expect(isLastOnboardingStep('ai')).toBe(false)
  })

  it('进度从 1 开始并带步骤名', () => {
    expect(onboardingProgress('welcome')).toEqual({ current: 1, total: 6, label: '欢迎' })
    expect(onboardingProgress('done')).toEqual({ current: 6, total: 6, label: '准备就绪' })
  })

  it('相邻步骤：首页无上一步、末页无下一步', () => {
    expect(onboardingNeighbors('welcome')).toEqual({ prev: null, next: 'import' })
    expect(onboardingNeighbors('organize')).toEqual({ prev: 'import', next: 'extension' })
    expect(onboardingNeighbors('done')).toEqual({ prev: 'ai', next: null })
  })
})
