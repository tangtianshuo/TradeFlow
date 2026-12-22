import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import {
  DatahubClientService,
  DatahubNotConfiguredError,
  DatahubUnavailableError,
} from './datahub-client.service'

const TOKEN_URL = 'http://localhost:3101/api/open/v1/auth/token'
const SEARCH_URL = 'http://localhost:3101/api/open/v1/companies'
const EMPTY_PAGE = { list: [], total: 0 }

function createClient(overrides: Record<string, unknown> = {}): DatahubClientService {
  const config: Record<string, unknown> = {
    'datahub.baseUrl': 'http://localhost:3101',
    'datahub.appId': 'flow-internal',
    'datahub.appSecret': 'dev-flow-internal-secret-change-me',
    'datahub.timeoutMs': 1000,
    'datahub.breakerThreshold': 3,
    'datahub.breakerCooldownMs': 50,
    ...overrides,
  }
  const configService = { get: (path: string) => config[path] } as unknown as ConfigService
  return new DatahubClientService(configService)
}

/** 构造平台统一信封响应（code=0 携 data；非 0 为业务错误） */
function envelopeResponse(data: unknown, status = 200): Response {
  const body = status === 429 ? data : { code: 0, data }
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

function tokenResponse(expiresIn = '2h'): Response {
  return envelopeResponse({ token: 'test-token', expiresIn })
}

function businessResponse(code: number, message: string, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve({ code, message }),
  } as unknown as Response
}

/** 按调用次序排队响应（每次 fetch——含换发——各消费一个），末尾兜底 token 防意外穿透 */
function queueResponses(responses: (Response | Error)[]): void {
  const fetchMock = global.fetch as unknown as jest.Mock
  for (const response of responses) {
    fetchMock.mockImplementationOnce(response instanceof Error
      ? () => Promise.reject(response)
      : () => Promise.resolve(response))
  }
  fetchMock.mockImplementation(() => Promise.resolve(tokenResponse()))
}

const callUrls = (): string[] =>
  (global.fetch as unknown as jest.Mock).mock.calls.map(call => String(call[0]))

describe('DatahubClientService', () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof global.fetch
  })

  it('按来源编码精确匹配 UUID，平台不返回 ID 时禁止降级为全来源', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    queueResponses([tokenResponse(), envelopeResponse([{ code: 'ocp-gb-fts', id }]), envelopeResponse([{ code: 'ocp-gb-fts' }])])
    const client = createClient()
    expect(await client.resolveSourceId('ocp-gb-fts')).toBe(id)
    await expect(client.resolveSourceId('ocp-gb-fts')).rejects.toThrow('DATAHUB_SOURCE_ID_OCP_GB_FTS')
    expect(await createClient({ DATAHUB_SOURCE_ID_OCP_GB_FTS: id }).resolveSourceId('ocp-gb-fts')).toBe(id)
  })

  it('未配置凭据时应拒绝调用且不发起网络请求', async () => {
    const client = createClient({ 'datahub.appId': '', 'datahub.appSecret': '' })
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubNotConfiguredError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('首次调用应换发 token 并携带 Bearer 请求检索端点', async () => {
    queueResponses([tokenResponse(), envelopeResponse(EMPTY_PAGE)])
    const client = createClient()
    const result = await client.searchCompanies({ country: 'GB' })
    expect(result).toEqual(EMPTY_PAGE)
    const headers = (fetchMock.mock.calls[1][1] as { headers?: Record<string, string> }).headers ?? {}
    expect(callUrls()[0]).toBe(TOKEN_URL)
    expect(callUrls()[1]).toBe(`${SEARCH_URL}?country=GB`)
    expect(headers.Authorization).toBe('Bearer test-token')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('并发月片共用一次凭证换发，失败后下一批可以重新申请', async () => {
    const client = createClient()
    queueResponses([businessResponse(429, '请求过于频繁', 429)])
    const first = await Promise.allSettled(Array.from({ length: 12 }, () => client.searchProcesses()))
    expect(first.every(item => item.status === 'rejected')).toBe(true)
    expect(callUrls()).toEqual([TOKEN_URL])
    queueResponses([tokenResponse(), ...Array.from({ length: 12 }, () => envelopeResponse(EMPTY_PAGE))])
    await Promise.all(Array.from({ length: 12 }, () => client.searchProcesses()))
    expect(callUrls().filter(url => url === TOKEN_URL)).toHaveLength(2)
  })

  it('缓存有效期内连续调用应只换发一次', async () => {
    queueResponses([tokenResponse(), envelopeResponse(EMPTY_PAGE), envelopeResponse(EMPTY_PAGE)])
    const client = createClient()
    await client.searchCompanies({})
    await client.searchCompanies({})
    const tokenCalls = callUrls().filter(url => url === TOKEN_URL)
    expect(tokenCalls).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('token 临过期（余量不足 60s）应重新换发', async () => {
    queueResponses([tokenResponse('45s'), envelopeResponse(EMPTY_PAGE), tokenResponse('45s'), envelopeResponse(EMPTY_PAGE)])
    const client = createClient()
    await client.searchCompanies({})
    await client.searchCompanies({})
    const tokenCalls = callUrls().filter(url => url === TOKEN_URL)
    expect(tokenCalls).toHaveLength(2)
  })

  it('检索 401 时应强制重换发一次并重试成功', async () => {
    queueResponses([
      tokenResponse(),
      envelopeResponse(EMPTY_PAGE, 401),
      tokenResponse(),
      envelopeResponse({ list: [{ id: 'c1' }], total: 1 }),
    ])
    const client = createClient()
    const result = await client.searchCompanies({})
    expect(result.list).toEqual([{ id: 'c1' }])
    expect(callUrls()[2]).toBe(TOKEN_URL)
    expect(callUrls()[3]).toBe(SEARCH_URL)
  })

  it('429 应抛限流错误携带复位时间且不计入熔断', async () => {
    queueResponses([
      tokenResponse(),
      envelopeResponse({ code: 1200003, message: '日配额超限', data: { scope: 'daily', resetAt: '2026-12-21T00:00:00.000Z' } }, 429),
      tokenResponse(),
      envelopeResponse(EMPTY_PAGE),
    ])
    const client = createClient()
    await expect(client.searchCompanies({})).rejects.toMatchObject({
      scope: 'daily',
      resetAt: '2026-12-21T00:00:00.000Z',
    })
    await expect(client.searchCompanies({})).resolves.toBeDefined()
  })

  it('检索连续网络失败达阈值应熔断并在冷却期内本地拒绝', async () => {
    const client = createClient({ 'datahub.breakerThreshold': 2, 'datahub.breakerCooldownMs': 10_000 })
    queueResponses([
      tokenResponse(),
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
    ])
    // 第一次调用：换发成功，检索两次网络尝试均失败 → 连续失败 1
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubUnavailableError)
    // 第二次调用：token 走缓存，检索再次失败 → 连续失败 2 ≥ 阈值，熔断开启
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubUnavailableError)
    // 第三次调用：冷却期内本地拒绝，不再发起任何网络请求
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubUnavailableError)
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('熔断冷却期满应放行试探请求', async () => {
    const client = createClient({ 'datahub.breakerThreshold': 1, 'datahub.breakerCooldownMs': 30 })
    queueResponses([tokenResponse(), new Error('ECONNREFUSED'), new Error('ECONNREFUSED')])
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubUnavailableError)
    await new Promise(resolve => setTimeout(resolve, 60))
    queueResponses([envelopeResponse(EMPTY_PAGE)])
    await expect(client.searchCompanies({})).resolves.toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('平台业务 code 非 0 应抛业务错误携带分段码', async () => {
    queueResponses([tokenResponse(), businessResponse(1200010, '来源不存在')])
    const client = createClient()
    await expect(client.searchCompanies({})).rejects.toMatchObject({
      code: 1200010,
      message: '来源不存在',
    })
  })

  it('2xx 响应体非 JSON 信封应抛不可用错误', async () => {
    queueResponses([tokenResponse(), { status: 200, ok: true, json: () => Promise.resolve(null) } as unknown as Response])
    const client = createClient()
    await expect(client.searchCompanies({})).rejects.toBeInstanceOf(DatahubUnavailableError)
  })

  it('查询参数应剔除空值并按原序拼接', async () => {
    queueResponses([tokenResponse(), envelopeResponse(EMPTY_PAGE)])
    const client = createClient()
    await client.searchCompanies({ name: 'acme', country: 'GB', identifierScheme: '', pageNo: 1 })
    expect(callUrls()[1]).toBe(`${SEARCH_URL}?name=acme&country=GB&pageNo=1`)
  })

  it('凭证被平台拒绝（换发业务错误）应直接上抛不计熔断', async () => {
    queueResponses([businessResponse(1200001, 'appSecret 不匹配'), businessResponse(1200001, 'appSecret 不匹配')])
    const client = createClient()
    await expect(client.searchCompanies({})).rejects.toMatchObject({
      code: 1200001,
    })
    // 两次换发失败（阈值 3）均以业务错误上抛，未触发熔断网络拒绝
    await expect(client.searchCompanies({})).rejects.toMatchObject({
      code: 1200001,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
