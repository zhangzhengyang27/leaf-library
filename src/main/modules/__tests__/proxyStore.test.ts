import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProxyFile, writeProxyFile } from '../proxyStore'
import { DEFAULT_PROXY_SETTINGS } from '../../../shared/proxySettings'

describe('proxyStore', () => {
  let dir = ''
  let file = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'leaf-proxy-'))
    file = join(dir, 'proxy.json')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('文件不存在或损坏时回退默认跟随系统', () => {
    expect(readProxyFile(file)).toEqual(DEFAULT_PROXY_SETTINGS)
    writeFileSync(file, '{not json', 'utf8')
    expect(readProxyFile(file)).toEqual(DEFAULT_PROXY_SETTINGS)
  })

  it('非法自定义配置（缺地址/端口）回退默认，合法配置可往返', () => {
    writeFileSync(file, JSON.stringify({ mode: 'custom', host: '', port: 0 }), 'utf8')
    expect(readProxyFile(file)).toEqual(DEFAULT_PROXY_SETTINGS)

    const settings = {
      mode: 'custom' as const,
      protocol: 'socks5' as const,
      host: '127.0.0.1',
      port: 1080,
      bypass: '<local>,*.local'
    }
    writeProxyFile(file, settings)
    expect(readProxyFile(file)).toEqual(settings)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(settings)
  })
})
