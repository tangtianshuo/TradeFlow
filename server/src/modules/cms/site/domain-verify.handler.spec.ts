import { afterEach, describe, expect, it, jest } from '@jest/globals'
import * as dns from 'node:dns/promises'
import type { Repository } from 'typeorm'

import { CMS_TLS_STATUS } from '../cms.constants'
import { normalizeHost } from '../cms.utils'
import { CmsDomainVerifyHandler } from './domain-verify.handler'
import type { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'

jest.mock('node:dns/promises', () => ({
  resolveCname: jest.fn(),
  resolve4: jest.fn(),
  resolve6: jest.fn(),
  lookup: jest.fn(),
}))

describe('normalizeHost 与 CmsDomainVerifyHandler SSRF 防护', () => {
  const mockedDns = dns as jest.Mocked<typeof dns>

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('normalizeHost 拒绝纯 IPv4 与 IPv6 字面量，仅接受合法域名', () => {
    expect(normalizeHost(' HTTPS://PoenyHome.COM:443/ ')).toBe('poenyhome.com')
    expect(() => normalizeHost('127.0.0.1')).toThrow()
    expect(() => normalizeHost('http://169.254.169.254/latest/meta-data')).toThrow()
    expect(() => normalizeHost('10.0.0.1:8080')).toThrow()
    expect(() => normalizeHost('[::1]:443')).toThrow()
    expect(() => normalizeHost('2001:db8::1')).toThrow()
  })

  it('probeDns 与 probeTls 在域名解析命中内网/环回/云元数据网段时阻断探测', async () => {
    const handler = new CmsDomainVerifyHandler({} as Repository<CmsSiteDomainEntity>)

    mockedDns.resolveCname.mockRejectedValue(new Error('ENODATA'))
    mockedDns.resolve4.mockResolvedValue(['169.254.169.254'])
    mockedDns.resolve6.mockRejectedValue(new Error('ENODATA'))

    const dnsRes = await handler.probeDns('ssrf.attacker.example')
    expect(dnsRes.resolved).toBe(false)
    expect(dnsRes.error).toContain('禁止探测')

    mockedDns.lookup.mockResolvedValue([
      { address: '127.0.0.1', family: 4 },
    ] as never)

    const tlsRes = await handler.probeTls('rebind.attacker.example')
    expect(tlsRes.status).toBe(CMS_TLS_STATUS.ERROR)
    expect(tlsRes.error).toContain('禁止探测')
  })
})
