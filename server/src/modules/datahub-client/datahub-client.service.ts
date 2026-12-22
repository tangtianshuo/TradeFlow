/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: NovaDataHub 开放网关薄客户端：token 自动换发缓存、熔断降级与开放检索端点封装
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { isUUID } from 'class-validator'

import type {
  DatahubAwardQuery,
  DatahubAwardVo,
  DatahubCompanyDetailVo,
  DatahubCompanyQuery,
  DatahubCompanyVo,
  DatahubCursorPageVo,
  DatahubDatasetVo,
  DatahubEnvelope,
  DatahubProcessDetailVo,
  DatahubProcessQuery,
  DatahubProcessVo,
  DatahubTokenVo,
} from './datahub-client.types'

/** 未配置凭据：调用方经 isConfigured() 隐藏入口，直调时抛本错误 */
export class DatahubNotConfiguredError extends Error {
  constructor() {
    super('DataHub 客户端未配置（DATAHUB_BASE_URL / DATAHUB_APP_ID / DATAHUB_APP_SECRET）')
    this.name = 'DatahubNotConfiguredError'
  }
}

/** 平台不可用：网络失败 / 5xx / 熔断冷却中——调用方据此降级到既有来源 */
export class DatahubUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DatahubUnavailableError'
  }
}

/** 平台限流：配额耗尽属正常业务态，不计熔断，上层按 resetAt 决定重试或降级 */
export class DatahubRateLimitedError extends Error {
  constructor(
    readonly scope: 'daily' | 'monthly',
    readonly resetAt: string | null,
  ) {
    super(`DataHub 配额超限（${scope}），${resetAt ? `复位时间 ${resetAt}` : '复位时间未知'}`)
    this.name = 'DatahubRateLimitedError'
  }
}

/** 平台业务错误：携带平台九位分段错误码 */
export class DatahubBusinessError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'DatahubBusinessError'
  }
}

interface TokenCache {
  token: string
  /** 绝对过期时点（毫秒） */
  expiresAt: number
}

interface RawResponse {
  status: number
  body: unknown
}

/** token 临过期提前换发余量，避免边界上发出已过期 token */
const TOKEN_REFRESH_MARGIN_MS = 60_000
/** 瞬断重试间隔 */
const RETRY_DELAY_MS = 500
/** expiresIn 无法解析时的保守缓存时长（按半个最小有效期处理，宁多换发不冒险） */
const FALLBACK_TTL_MS = 30 * 60_000

@Injectable()
export class DatahubClientService {
  private readonly logger = new Logger(DatahubClientService.name)

  private tokenRequest: Promise<string> | null = null
  private tokenCache: TokenCache | null = null
  private consecutiveFailures = 0
  /** 熔断开启时点 + 冷却时长内拒绝请求（0 = 熔断关闭） */
  private breakerOpenUntil = 0

  constructor(private readonly configService: ConfigService) {}

  /** 凭据是否齐备：调用方据此隐藏 / 展示 DataHub 入口 */
  isConfigured(): boolean {
    return Boolean(this.baseUrl() && this.configService.get<string>('datahub.appId') && this.configService.get<string>('datahub.appSecret'))
  }

  /** 来源编码只在本地用于聚合，平台检索要求来源 UUID v4。每个任务在分片前解析一次。 */
  async resolveSourceId(code: string): Promise<string> {
    const key = 'DATAHUB_SOURCE_ID_' + code.toUpperCase().replace(/-/g, '_')
    let id = this.configService.get<string>(key)?.trim()
    if (!id) {
      const dataset = (await this.getDatasets()).find(item => item.code === code)
      id = dataset?.sourceId ?? dataset?.id
    }
    if (!id || !isUUID(id, '4')) {
      throw new DatahubUnavailableError(`来源 ${code} 缺少有效 UUID，请配置 ${key}`)
    }
    return id
  }

  /** 采购流程检索（keyset 游标：pagination.cursor null = 末页） */
  async searchProcesses(query: DatahubProcessQuery = {}): Promise<DatahubCursorPageVo<DatahubProcessVo>> {
    return this.request('/procurement/processes', this.flatten(query))
  }

  /** 采购流程详情（授标 / 合同 / 条目 / 参与方聚合，联系方式仅 hasContact） */
  async getProcessDetail(id: string): Promise<DatahubProcessDetailVo> {
    return this.request(`/procurement/processes/${id}`)
  }

  /** 授标检索（供应商视角过滤 + 流程回溯键 ocid / processId） */
  async searchAwards(query: DatahubAwardQuery = {}): Promise<DatahubCursorPageVo<DatahubAwardVo>> {
    return this.request('/procurement/awards', this.flatten(query))
  }

  /** 企业检索（跨源归并主数据，offset 分页） */
  async searchCompanies(query: DatahubCompanyQuery = {}): Promise<{ list: DatahubCompanyVo[], total: number }> {
    return this.request('/companies', this.flatten(query))
  }

  /** 企业详情 + 最近参与流程 */
  async getCompanyDetail(id: string): Promise<DatahubCompanyDetailVo> {
    return this.request(`/companies/${id}`)
  }

  /** 数据集健康：来源公开元数据 + 最新快照规模 */
  async getDatasets(): Promise<DatahubDatasetVo[]> {
    return this.request('/datasets')
  }

  // ———————— 内部：请求编排 ————————

  private async request<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    if (!this.isConfigured()) throw new DatahubNotConfiguredError()
    this.assertBreakerClosed()

    const query = new URLSearchParams(params).toString()
    const url = `${this.baseUrl()}/api/open/v1${path}${query ? `?${query}` : ''}`

    const token = await this.ensureToken()
    let response = await this.execute(url, token)

    // 401：token 失效（平台重置密钥即时吊销旧 token）→ 强制重换发一次后重试，仅一次防循环
    if (response.status === 401) {
      if (this.tokenCache?.token === token) this.tokenCache = null
      response = await this.execute(url, await this.ensureToken())
    }

    if (response.status === 429) throw this.toRateLimited(response.body)
    if (response.status >= 500) {
      this.registerFailure()
      throw new DatahubUnavailableError(`DataHub 服务异常（${response.status}）`)
    }
    if (response.status < 200 || response.status >= 300) {
      throw this.toBusinessError(response.status, response.body)
    }

    this.registerSuccess()
    return this.unwrap<T>(response.body)
  }

  /** 单次网络执行：超时中止 + 瞬断重试一次；仍失败计入熔断并抛不可用错误 */
  private async execute(url: string, token: string): Promise<RawResponse> {
    const timeoutMs = this.configService.get<number>('datahub.timeoutMs') ?? 10_000
    let lastError: unknown = null
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        const body: unknown = await this.safeJson(response)
        return { status: response.status, body }
      }
      catch (error) {
        lastError = error
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
      }
      finally {
        clearTimeout(timer)
      }
    }
    this.registerFailure()
    throw new DatahubUnavailableError(`DataHub 网络不可达：${lastError instanceof Error ? lastError.message : String(lastError)}`)
  }

  /** 熔断检查：冷却期内直接拒绝，不发网络请求 */
  private assertBreakerClosed(): void {
    if (Date.now() < this.breakerOpenUntil) {
      throw new DatahubUnavailableError('DataHub 熔断冷却中，请求被本地拒绝')
    }
  }

  private registerSuccess(): void {
    this.consecutiveFailures = 0
    this.breakerOpenUntil = 0
  }

  private registerFailure(): void {
    this.consecutiveFailures += 1
    const threshold = this.configService.get<number>('datahub.breakerThreshold') ?? 5
    if (this.consecutiveFailures >= threshold) {
      const cooldownMs = this.configService.get<number>('datahub.breakerCooldownMs') ?? 60_000
      this.breakerOpenUntil = Date.now() + cooldownMs
      this.logger.warn(`DataHub 连续失败 ${this.consecutiveFailures} 次，熔断开启 ${cooldownMs}ms`)
    }
  }

  // ———————— 内部：凭证换发 ————————

  private async ensureToken(): Promise<string> {
    const cached = this.tokenCache
    if (cached && cached.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) return cached.token

    // 多来源、多月份并发启动时共享同一次换发，避免触发平台认证限流。
    this.tokenRequest ??= this.issueToken().finally(() => {
      this.tokenRequest = null
    })
    return this.tokenRequest
  }

  private async issueToken(): Promise<string> {
    const url = `${this.baseUrl()}/api/open/v1/auth/token`
    const payload = JSON.stringify({
      appId: this.configService.get<string>('datahub.appId'),
      appSecret: this.configService.get<string>('datahub.appSecret'),
    })
    const timeoutMs = this.configService.get<number>('datahub.timeoutMs') ?? 10_000
    let lastError: unknown = null
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal,
        })
        const body: unknown = await this.safeJson(response)
        if (response.status < 200 || response.status >= 300) {
          throw this.toBusinessError(response.status, body)
        }
        const issued = this.unwrap<DatahubTokenVo>(body)
        this.tokenCache = {
          token: issued.token,
          expiresAt: Date.now() + this.parseExpiresIn(issued.expiresIn),
        }
        return issued.token
      }
      catch (error) {
        // 平台业务错误（凭证被拒等）直接上抛不计熔断；仅网络层失败重试并计入熔断
        if (error instanceof DatahubBusinessError) throw error
        lastError = error
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
      }
      finally {
        clearTimeout(timer)
      }
    }
    this.registerFailure()
    throw new DatahubUnavailableError(`DataHub 凭证换发失败：${lastError instanceof Error ? lastError.message : String(lastError)}`)
  }

  /** 解析平台 expiresIn 原文（如 '2h' / '30m' / '300s'）为毫秒 */
  private parseExpiresIn(raw: string): number {
    const match = /^(\d+)([smh])$/.exec(raw ?? '')
    if (!match) return FALLBACK_TTL_MS
    const unitMs = { s: 1_000, m: 60_000, h: 3_600_000 }[match[2] as 's' | 'm' | 'h']
    return Number(match[1]) * unitMs
  }

  // ———————— 内部：响应解包 ————————

  private async safeJson(response: Response): Promise<unknown> {
    try {
      return await response.json()
    }
    catch {
      return null
    }
  }

  private unwrap<T>(body: unknown): T {
    const envelope = body as Partial<DatahubEnvelope<T>> | null
    if (!envelope || typeof envelope.code !== 'number') {
      throw new DatahubUnavailableError('DataHub 响应信封缺失或格式非法')
    }
    if (envelope.code !== 0) {
      throw new DatahubBusinessError(envelope.code, envelope.message ?? 'DataHub 业务错误')
    }
    return envelope.data as T
  }

  private toRateLimited(body: unknown): DatahubRateLimitedError {
    const data = (body as { data?: { scope?: string, resetAt?: string } } | null)?.data
    const scope = data?.scope === 'monthly' ? 'monthly' : 'daily'
    return new DatahubRateLimitedError(scope, data?.resetAt ?? null)
  }

  private toBusinessError(status: number, body: unknown): DatahubBusinessError {
    const envelope = body as Partial<DatahubEnvelope<unknown>> | null
    const code = typeof envelope?.code === 'number' ? envelope.code : status
    const message = envelope?.message ?? `DataHub 请求失败（HTTP ${status}）`
    return new DatahubBusinessError(code, message)
  }

  // ———————— 内部：参数与配置 ————————

  /** 查询对象转查询串键值：仅接受字符串与数字，其余类型与空值剔除 */
  private flatten(query: object): Record<string, string> {
    const params: Record<string, string> = {}
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === 'string' && value !== '') params[key] = value
      else if (typeof value === 'number') params[key] = String(value)
    }
    return params
  }

  private baseUrl(): string {
    return (this.configService.get<string>('datahub.baseUrl') ?? '').replace(/\/+$/, '')
  }
}
