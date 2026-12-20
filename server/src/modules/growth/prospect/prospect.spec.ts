import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import { identity, parseResults, ProspectSources, reservation } from './prospect-sources'
import type { RunDto } from './prospect.dto'
import { ProspectHandler } from './prospect.handler'
import { ProspectService } from './prospect.service'
import { ProspectSettings } from './settings.service'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

const input: RunDto = {
  source: 'importyeti',
  market: 'USA',
  siteId: 'site',
  requestId: 'id',
  term: 'air filters',
  limit: 10,
  page: 2,
  confirmSpend: true,
}
const sources = new ProspectSources(
  environment({
    prospect: { importyetiKey: 'test', importyetiLimit: 10, tavilyKey: 'test', tavilyLimit: 5 },
  }),
)
function environment(values: Record<string, unknown>) {
  const db = { getRepository: () => ({ findOne: () => null }) }
  return new ProspectSettings(db as never, new ConfigService(values), {} as never)
}

afterEach(() => {
  jest.restoreAllMocks()
})

describe('采购来源的请求与证据', () => {
  it('海运请求按页偏移，仅保留企业采购指标，以实扣点数结算', async () => {
    const call = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        Response.json({
          requestCost: 0.1,
          creditsRemaining: 100,
          data: [
            {
              company_name: 'Sample Co.',
              company_link: '/company/sample-co',
              matching_shipments: 8,
              company_total_shipments: 10,
              specialization: 80,
              company_suppliers: ['Acme'],
              total_suppliers: 2,
              product_description: ['Filters'],
            },
          ],
        }),
      )
    const result = await sources.search(input)
    expect(call).toHaveBeenCalledWith(
      'https://data.importyeti.com/v1.0/product/air%20filters/companies?page_size=10&offset=10',
      expect.objectContaining({
        headers: { IYApiKey: 'test', Accept: 'application/json' },
        redirect: 'error',
      }),
    )
    expect(result.spent).toBe(1)
    expect(result.candidates[0]?.signal).toMatchObject({
      matched: 8,
      shipments: 10,
      share: 80,
      suppliers: ['Acme'],
      supplierCount: 2,
    })
    expect(result).not.toHaveProperty('creditsRemaining')
  })
  it('多语言公告去重并保留采购方和中标方的角色，不猜测跨国标段对应关系', () => {
    const notice = {
      'publication-number': '123-2026',
      'buyer-name': { deu: ['ABC GmbH', 'ABC GmbH'] },
      'winner-name': { eng: ['Firm'] },
      'winner-country': ['DEU', 'FRA'],
      'main-classification-proc': ['42514310'],
    }
    const result = parseResults(
      { notices: [notice] },
      { ...input, market: 'DEU', source: 'ted', term: '42514310' },
    )
    expect(result.candidates).toHaveLength(2)
    expect(result.candidates[0]).toMatchObject({ market: 'DEU', signal: { role: 'buyer', main: true } })
    expect(result.candidates[1]).toMatchObject({ market: 'UNK', signal: { role: 'winner' } })
    const buyer = result.candidates[0]
    expect(identity(buyer)).toBe(identity({ ...buyer, name: 'abc   gmbh.' }))
    expect(identity(buyer)).not.toBe(identity({ ...buyer, market: 'FRA' }))
  })
  it('网页来源拒绝站外协议与聚合平台，站内路径共享域名，去除邮箱和查询参数', async () => {
    const call = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        Response.json({
          results: [
            { url: 'https://www.example.org/a?token=secret', content: 'info@example.org' },
            { url: 'http://example.org/b' },
            { url: 'javascript:alert(1)' },
            { url: 'https://linkedin.com/x' },
          ],
          usage: { credits: 1 },
        }),
      )
    const result = await sources.search({ ...input, page: 1, source: 'tavily' })
    expect(call).toHaveBeenCalledTimes(1)
    expect(result.spent).toBe(10)
    expect(result.candidates.map(identity)).toEqual(['host:example.org', 'host:example.org'])
    expect(JSON.stringify(result)).not.toMatch(/secret|info@/)
  })
  it('异常响应与未知账单不按免费成功处理', async () => {
    expect(parseResults({ data: [] }, input).spent).toBeNull()
    expect(() => parseResults({ data: [{ id: 'bad' }] }, input)).toThrow('未识别')
    expect(() => parseResults({ notices: [], timedOut: true }, { ...input, source: 'ted' })).toThrow('超时')
    const call = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('test-secret', { status: 429 }))
    await expect(sources.search(input)).rejects.toThrow('来源返回 429，请求受限')
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('无有效配置时禁止外部调用', async () => {
    const call = jest.spyOn(global, 'fetch')
    const client = new ProspectSources(environment({}))
    await expect(client.search(input)).rejects.toThrow('未配置')
    expect(call).not.toHaveBeenCalled()
  })
})

describe('站点权限、付费确认与防重放', () => {
  it('校验美国市场、关键词、页大小和扣费确认，限制 TED 查询表达式', () => {
    expect(reservation(input)).toBe(10)
    for (const patch of [{ market: 'DEU' }, { term: '..' }, { limit: 51 }, { confirmSpend: false }])
      expect(() => reservation({ ...input, ...patch })).toThrow()
    expect(() => reservation({ ...input, source: 'tavily' })).toThrow()
    expect(() =>
      reservation({ ...input, source: 'ted', term: '1 OR 1', start: '2026-01-01', end: '2026-01-02' }),
    ).toThrow()
  })
  it('查询和任务权限不能代替海运扣点授权，越权站点在访问数据前被阻止', async () => {
    const scope = { assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined) }
    const service = new ProspectService(
      {} as never,
      scope as never,
      { getUserPermissionCodes: () => [P.PROSPECT_QUERY, P.PROSPECT_RUN] } as never,
      {} as never,
      sources,
    )
    await expect(service.create('a', input)).rejects.toThrow('权限')
    scope.assertSiteAccess.mockRejectedValue(new Error('超出范围'))
    await expect(service.pool('a', { siteId: 'site', pageNo: 1, pageSize: 10 })).rejects.toThrow('超出范围')
  })
  it('租约恢复和并发领取均不重放付费请求', async () => {
    const call = jest.spyOn(global, 'fetch')
    const handler = new ProspectHandler(
      {
        getRepository: () => ({ update: () => ({ affected: 0 }), findOneBy: () => ({ state: 'running' }) }),
      } as never,
      {} as never,
      sources,
    )
    await expect(handler.handle({ payload: { runId: 'id' } } as never)).resolves.toMatchObject({
      outcome: 'unknown',
    })
    expect(call).not.toHaveBeenCalled()
  })
})
