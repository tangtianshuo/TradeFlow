import { describe, expect, it } from 'vitest'

import { normalizeSiteHost, resolveSupportedLocale } from './site-host'

describe('site-host', () => {
  it('应正确规范化合法域名并剥离端口与空白', () => {
    expect(normalizeSiteHost('BrandA.Example.COM:3100')).toBe('branda.example.com')
    expect(normalizeSiteHost('shop.brandb.com, proxy.internal')).toBe('shop.brandb.com')
    expect(normalizeSiteHost('localhost:3100')).toBe('localhost')
  })

  it('空值或含非法字符的 Host 应返回 null', () => {
    expect(normalizeSiteHost(undefined)).toBeNull()
    expect(normalizeSiteHost('')).toBeNull()
    expect(normalizeSiteHost('bad host/path')).toBeNull()
    expect(normalizeSiteHost('../evil.com')).toBeNull()
  })

  it('P0 语种解析仅输出 zh-CN 或 en', () => {
    expect(resolveSupportedLocale('zh-CN')).toBe('zh-CN')
    expect(resolveSupportedLocale('zh')).toBe('zh-CN')
    expect(resolveSupportedLocale('en-US')).toBe('en')
    expect(resolveSupportedLocale(undefined)).toBe('en')
  })
})
