import { describe, expect, it } from 'vitest'
import { resolveMcpToolPolicy } from '../policy'

describe('resolveMcpToolPolicy', () => {
  it('defaults unannotated tools to ask and read-only tools to allow', () => {
    expect(resolveMcpToolPolicy({}, 'write')).toBe('ask')
    expect(resolveMcpToolPolicy({}, 'read', { readOnlyHint: true })).toBe('allow')
  })

  it('honours explicit per-tool and default policy', () => {
    const cfg = {
      toolPolicy: {
        default: 'ask' as const,
        tools: { read_a: 'allow' as const, hidden: 'disable' as const }
      }
    }
    expect(resolveMcpToolPolicy(cfg, 'read_a', { readOnlyHint: true })).toBe('allow')
    expect(resolveMcpToolPolicy(cfg, 'write_b')).toBe('ask')
    expect(resolveMcpToolPolicy(cfg, 'hidden')).toBe('disable')
  })

  it('never allows destructive tools even when configured as allow', () => {
    expect(
      resolveMcpToolPolicy(
        { toolPolicy: { default: 'allow', tools: { rm: 'allow' } } },
        'rm',
        { destructiveHint: true }
      )
    ).toBe('ask')
    expect(
      resolveMcpToolPolicy(
        { toolPolicy: { default: 'allow', tools: { rm: 'disable' } } },
        'rm',
        { destructiveHint: true }
      )
    ).toBe('disable')
  })

  it('inherits default allow only for non-destructive tools', () => {
    expect(resolveMcpToolPolicy({ toolPolicy: { default: 'allow' } }, 'x')).toBe('allow')
    expect(resolveMcpToolPolicy({ toolPolicy: { default: 'disable' } }, 'x')).toBe('disable')
  })
})