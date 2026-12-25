import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROXY_SETTINGS,
  buildProxyConfig,
  normalizeBypassRules,
  normalizeProxySettings,
  proxySettingsSummary,
  validateProxySettings
} from '../proxySettings'

describe('proxySettings', () => {
  it('空/非法输入回退默认跟随系统', () => {
    expect(normalizeProxySettings(null)).toEqual(DEFAULT_PROXY_SETTINGS)
    expect(normalizeProxySettings({ mode: 'bogus', port: 'x' })).toEqual(DEFAULT_PROXY_SETTINGS)
  })

  it('保留合法自定义字段并修剪空白', () => {
    expect(
      normalizeProxySettings({
        mode: 'custom',
        protocol: 'socks5',
        host: '  127.0.0.1 ',
        port: 1080,
        bypass: ' localhost, 192.168.0.0/16 '
      })
    ).toEqual({
      mode: 'custom',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      bypass: 'localhost, 192.168.0.0/16'
    })
  })

  it('校验自定义代理地址与端口', () => {
    const base = { ...DEFAULT_PROXY_SETTINGS, mode: 'custom' as const }
    expect(validateProxySettings({ ...base, host: '127.0.0.1', port: 7890 })).toBeNull()
    expect(validateProxySettings(base)).toBe('请填写代理服务器地址')
    expect(validateProxySettings({ ...base, host: 'bad host', port: 7890 })).toBe(
      '代理服务器地址不能包含空白字符'
    )
    expect(validateProxySettings({ ...base, host: '127.0.0.1', port: 0 })).toBe(
      '代理端口必须是 1–65535 的整数'
    )
    expect(validateProxySettings({ ...base, host: '127.0.0.1', port: 70000 })).toBe(
      '代理端口必须是 1–65535 的整数'
    )
  })

  it('非自定义模式无需地址与端口', () => {
    expect(validateProxySettings({ ...DEFAULT_PROXY_SETTINGS, mode: 'system' })).toBeNull()
    expect(validateProxySettings({ ...DEFAULT_PROXY_SETTINGS, mode: 'direct' })).toBeNull()
  })

  it('HTTP/HTTPS 代理同时覆盖两种规则', () => {
    const cfg = buildProxyConfig({
      mode: 'custom',
      protocol: 'http',
      host: '127.0.0.1',
      port: 7890,
      bypass: '<local>, *.local'
    })
    expect(cfg).toEqual({
      mode: 'fixed_servers',
      proxyRules: 'http=127.0.0.1:7890;https=127.0.0.1:7890',
      proxyBypassRules: '<local>;*.local'
    })
  })

  it('SOCKS5 生成 socks5:// 规则并规范化绕过列表', () => {
    const cfg = buildProxyConfig({
      mode: 'custom',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      bypass: 'localhost  10.0.0.0/8;*.internal'
    })
    expect(cfg.proxyRules).toBe('socks5://127.0.0.1:1080')
    expect(cfg.proxyBypassRules).toBe('localhost;10.0.0.0/8;*.internal')
    expect(normalizeBypassRules('  ')).toBe('')
  })

  it('系统/直连模式映射为 Chromium 模式并生成摘要', () => {
    expect(buildProxyConfig({ ...DEFAULT_PROXY_SETTINGS, mode: 'system' })).toEqual({
      mode: 'system'
    })
    expect(buildProxyConfig({ ...DEFAULT_PROXY_SETTINGS, mode: 'direct' })).toEqual({
      mode: 'direct'
    })
    expect(proxySettingsSummary(DEFAULT_PROXY_SETTINGS)).toBe('当前：跟随系统代理')
    expect(proxySettingsSummary({ ...DEFAULT_PROXY_SETTINGS, mode: 'direct' })).toBe(
      '当前：不使用代理（直连）'
    )
    expect(
      proxySettingsSummary({
        mode: 'custom',
        protocol: 'http',
        host: '127.0.0.1',
        port: 7890,
        bypass: ''
      })
    ).toBe('当前：HTTP 127.0.0.1:7890')
  })
})
