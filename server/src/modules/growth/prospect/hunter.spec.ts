import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import { candidates, corporateDomain, eligible, HunterClient } from './hunter.client'
import { HunterService } from './hunter.service'
import type { Prospect } from './prospect.entity'
import { ProspectSettings } from './settings.service'

const domain = 'buyer.example.org'
const email = 'rin@' + domain
const row = {
  type: 'personal',
  value: email,
  first_name: 'Rin',
  last_name: 'Demo',
  position: 'Purchasing Manager',
  provenance: 'found',
  confidence: 93,
}
const person = candidates([row], domain)[0]
const client = new HunterClient(environment({ prospect: { hunterKey: 'fixture', hunterLimit: 5 } }))
function environment(values: Record<string, unknown>) {
  const db = { getRepository: () => ({ findOne: () => null }) }
  return new ProspectSettings(db as never, new ConfigService(values), {} as never)
}

afterEach(() => {
  jest.restoreAllMocks()
})

describe('Hunter 采购岗位与邮箱验证', () => {
  it('企业域名允许官网格式，拦截免费邮箱、地址、平台及路径', () => {
    expect(corporateDomain(' HTTPS://WWW.Buyer.example.org/ ')).toBe(domain)
    for (const raw of [
      'gmail.com',
      'www.hotmail.com',
      'ted.europa.eu',
      '127.0.0.1',
      'name@example.org',
      'https://company.de/a',
    ])
      expect(() => corporateDomain(raw)).toThrow()
  })
  it('排除共享邮箱、异域、重名邮箱、非采购职位和匿名线索，优先采购决策候选', () => {
    const rows = [
      row,
      { ...row, value: email.toUpperCase() },
      { ...row, value: 'a@elsewhere.org' },
      { ...row, value: 'procurement@' + domain },
      { ...row, value: 'foo@' + domain, type: 'generic' },
      { ...row, value: 'media@' + domain, position: 'Media Buyer' },
      { ...row, value: 'sales@' + domain, position: 'Sales' },
      { ...row, value: 'john@' + domain, position: 'Leiter Einkauf', decision_maker: true },
    ]
    expect(candidates(rows, domain).map(c => c.email)).toEqual(['john@' + domain, email])
  })
  it('使用固定主机、个人邮箱及采购职务筛选，密钥只放请求头', async () => {
    const call = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({ data: { domain, emails: [row] } }))
    const result = await client.search(domain)
    const [url, init] = call.mock.calls[0]
    const target = url as URL
    expect(target.origin + target.pathname).toBe('https://api.hunter.io/v2/domain-search')
    expect(target.searchParams.get('job_titles')).toContain('procurement')
    expect(target.searchParams.get('limit')).toBe('10')
    expect(target.searchParams.get('type')).toBe('personal')
    expect(target.search).not.toContain('fixture')
    expect(init?.headers).toMatchObject({ 'X-API-KEY': 'fixture' })
    expect(result.spent).toBe(10)
    expect(result.people[0].status).toBe('unchecked')
  })
  it('无命中不消耗搜索点，不接受服务商跨域记录', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ data: { domain: null, emails: [] } }))
      .mockResolvedValueOnce(Response.json({ data: { domain: 'wrong.example.org', emails: [row] } }))
    await expect(client.search(domain)).resolves.toEqual({ spent: 0, people: [] })
    await expect(client.search(domain)).rejects.toThrow('不符')
  })
  it('验证使用供应商核验日，过期、无日期、全域接收均不能加入联系人', async () => {
    const valid = { ...person, status: 'valid' as const, verifiedOn: '2026-12-01' }
    const now = Date.parse('2026-12-17')
    expect(eligible(valid, now)).toBe(true)
    expect(eligible(valid, Date.parse('2027-01-15'))).toBe(false)
    expect(eligible({ ...valid, verifiedOn: '' }, now)).toBe(false)
    for (const status of ['accept_all', 'unknown', 'invalid', 'disposable', 'webmail'] as const)
      expect(eligible({ ...valid, status }, now)).toBe(false)
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          data: { email, status: 'valid', accept_all: true, verification: { date: '2026-12-01' } },
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: { email: 'other@' + domain, status: 'valid' } }))
    await expect(client.verify(person)).resolves.toMatchObject({ status: 'accept_all' })
    await expect(client.verify(person)).rejects.toThrow('不一致')
  })
  it('限流不重试、不透传响应正文，缺少密钥或使用固定测试密钥时禁用', async () => {
    const call = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('sensitive', { status: 429 }))
    await expect(client.search(domain)).rejects.toThrow('Hunter 返回 429，已限流或额度不足')
    for (const hunterKey of ['', 'test-api-key']) {
      const off = new HunterClient(environment({ prospect: { hunterKey, hunterLimit: 1 } }))
      await expect(off.search(domain)).rejects.toThrow('未启用')
    }
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('用服务端加密候选复核域名、有效状态与抑制名单', async () => {
    const verified = { ...person, status: 'valid', verifiedOn: new Date().toISOString().slice(0, 10) }
    const service = new HunterService(
      {} as never,
      {} as never,
      client,
      { decrypt: () => JSON.stringify([verified]) } as never,
      {} as never,
    )
    const p = { hunterSnapshot: 'encrypted', hunterDomain: domain } as Prospect
    const manager = { getRepository: () => ({ find: () => Promise.resolve([{ email }]) }) } as never
    await expect(service.personForImport(manager, p, person.id, domain)).rejects.toThrow('已被抑制')
    await expect(service.personForImport(manager, p, person.id, 'wrong.com')).rejects.toThrow('当前域名')
    await expect(service.personForImport(manager, p, 'forged', domain)).rejects.toThrow('当前域名')
  })
  it('已执行的任务再次领取不触发第二次 HTTP 请求', async () => {
    const request = jest.spyOn(global, 'fetch')
    const db = {
      getRepository: () => ({ update: () => ({ affected: 0 }), findOneBy: () => ({ state: 'done' }) }),
    }
    const service = new HunterService(db as never, {} as never, client, {} as never, {} as never)
    await expect(service.handle({ payload: { jobId: 'id' } } as never)).resolves.toMatchObject({
      outcome: 'succeeded',
    })
    expect(request).not.toHaveBeenCalled()
  })
})
