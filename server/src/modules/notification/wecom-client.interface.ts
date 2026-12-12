/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 企业微信客户端抽象接口与基于 fetch 的默认 HTTP 实现（含内存 access_token 缓存及过期自动刷新）
 */
import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'

export const WECOM_CLIENT = Symbol('WECOM_CLIENT')

const WECOM_API_BASE = 'https://qyapi.weixin.qq.com/cgi-bin'
const WECOM_REQUEST_TIMEOUT_MS = 10_000
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000
const TOKEN_INVALID_ERRCODES = new Set([40001, 40014, 42001, 42007])

export interface WeComTextCardInput {
  corpId: string
  agentId: string
  secretPlain: string
  toUser: string
  title: string
  description: string
  url: string
  btnTxt?: string
}

export interface WeComSendResult {
  errcode: number
  errmsg: string
  msgid?: string
  invaliduser?: string
}

export interface WeComClient {
  sendTextCard(input: WeComTextCardInput): Promise<WeComSendResult>
}

interface WeComGetTokenResponse {
  errcode?: number
  errmsg?: string
  access_token?: string
  expires_in?: number
}

interface WeComMessageSendResponse {
  errcode?: number
  errmsg?: string
  msgid?: string
  invaliduser?: string
}

interface CachedAccessToken {
  accessToken: string
  expiresAtMs: number
}

/** 构造企微移动端鉴权深链：{adminBaseUrl}/#{deepLinkPath}?from=wecom */
export function buildWecomDeepLink(adminBaseUrl: string, deepLinkPath: string): string {
  const base = adminBaseUrl.trim().replace(/\/+$/, '')
  const trimmedPath = deepLinkPath.trim() || '/'
  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`
  if (normalizedPath.includes('?')) {
    return normalizedPath.includes('from=wecom')
      ? `${base}/#${normalizedPath}`
      : `${base}/#${normalizedPath}&from=wecom`
  }
  return `${base}/#${normalizedPath}?from=wecom`
}

/** 检查企微返回中的 invaliduser 是否命中目标成员 */
export function hasInvalidWeComUser(
  invaliduser: string | null | undefined,
  targetWecomUserId: string,
): boolean {
  if (!invaliduser?.trim())
    return false
  const invalidList = invaliduser
    .split('|')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean)
  return invalidList.includes(targetWecomUserId.trim().toLowerCase())
}

/** 将企微返回 errcode 翻译为可操作的中文排障指引 */
export function resolveWeComErrorGuide(
  errcode: number | string | null | undefined,
  errmsg?: string | null,
  invaliduser?: string | null,
): string {
  const codeNum = Number(errcode)
  const trimmedMsg = errmsg?.trim()
  const baseMsg = trimmedMsg && trimmedMsg.length > 0 ? trimmedMsg : '未知错误'

  if (codeNum === 60020)
    return `[errcode=60020] ${baseMsg}（排障指引：请将当前服务器公网出口 IP 加入企业微信自建应用「企业可信 IP」白名单）`

  if (codeNum === 81013 || (codeNum === 0 && invaliduser?.trim())) {
    const codeLabel = codeNum === 0 ? '81013' : String(codeNum)
    return `[errcode=${codeLabel}] ${baseMsg}（排障指引：目标成员不在该企微自建应用可见范围内或 UserID 无效，请核对应用可见范围与员工映射）`
  }

  if (codeNum === 40001 || codeNum === 40013 || codeNum === 41002 || codeNum === 41004)
    return `[errcode=${codeNum}] ${baseMsg}（排障指引：CorpID 或应用 Secret 无效，请核对企业微信自建应用凭据配置）`

  if (codeNum === 301002)
    return `[errcode=301002] ${baseMsg}（排障指引：自建应用 AgentId 与 Secret 不匹配，或应用已被停用）`

  return `[errcode=${errcode ?? 'UNKNOWN'}] ${baseMsg}`
}

@Injectable()
export class HttpWeComClient implements WeComClient {
  private readonly tokenCache = new Map<string, CachedAccessToken>()
  private readonly inFlightTokens = new Map<string, Promise<string>>()

  async sendTextCard(input: WeComTextCardInput): Promise<WeComSendResult> {
    const accessToken = await this.getAccessToken(input.corpId, input.secretPlain, false)
    const firstResult = await this.postTextCard(accessToken, input)

    if (TOKEN_INVALID_ERRCODES.has(firstResult.errcode)) {
      this.invalidateToken(input.corpId, input.secretPlain)
      const refreshedToken = await this.getAccessToken(input.corpId, input.secretPlain, true)
      return this.postTextCard(refreshedToken, input)
    }

    return firstResult
  }

  /** 获取并缓存企微 access_token，临近过期或强制刷新时自动重新拉取 */
  async getAccessToken(corpId: string, secretPlain: string, forceRefresh = false): Promise<string> {
    const cacheKey = this.buildTokenCacheKey(corpId, secretPlain)
    if (!forceRefresh) {
      const cached = this.tokenCache.get(cacheKey)
      if (cached && Date.now() < cached.expiresAtMs)
        return cached.accessToken
    }

    const existingFlight = this.inFlightTokens.get(cacheKey)
    if (existingFlight)
      return existingFlight

    const promise = this.fetchAccessToken(corpId, secretPlain, cacheKey).finally(() => {
      this.inFlightTokens.delete(cacheKey)
    })
    this.inFlightTokens.set(cacheKey, promise)
    return promise
  }

  clearTokenCache(): void {
    this.tokenCache.clear()
  }

  private invalidateToken(corpId: string, secretPlain: string): void {
    this.tokenCache.delete(this.buildTokenCacheKey(corpId, secretPlain))
  }

  private buildTokenCacheKey(corpId: string, secretPlain: string): string {
    const secretHash = createHash('sha256').update(secretPlain).digest('hex')
    return `${corpId.trim()}:${secretHash}`
  }

  private async fetchAccessToken(
    corpId: string,
    secretPlain: string,
    cacheKey: string,
  ): Promise<string> {
    const url = `${WECOM_API_BASE}/gettoken?corpid=${encodeURIComponent(corpId.trim())}&corpsecret=${encodeURIComponent(secretPlain)}`
    const data = await this.requestJson<WeComGetTokenResponse>(url, { method: 'GET' })

    if ((data.errcode ?? 0) !== 0 || !data.access_token) {
      throw new Error(
        `获取企业微信 access_token 失败：${resolveWeComErrorGuide(data.errcode, data.errmsg)}`,
      )
    }

    const expiresInSec = Number(data.expires_in ?? 7200)
    const ttlMs = Math.max(1000, expiresInSec * 1000)
    const bufferMs = Math.min(TOKEN_REFRESH_BUFFER_MS, Math.floor(ttlMs / 2))
    this.tokenCache.set(cacheKey, {
      accessToken: data.access_token,
      expiresAtMs: Date.now() + ttlMs - bufferMs,
    })

    return data.access_token
  }

  private async postTextCard(accessToken: string, input: WeComTextCardInput): Promise<WeComSendResult> {
    const url = `${WECOM_API_BASE}/message/send?access_token=${encodeURIComponent(accessToken)}`
    const parsedAgentId = Number(input.agentId)
    const agentIdValue = Number.isInteger(parsedAgentId) && parsedAgentId > 0
      ? parsedAgentId
      : input.agentId

    const data = await this.requestJson<WeComMessageSendResponse>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        touser: input.toUser,
        msgtype: 'textcard',
        agentid: agentIdValue,
        textcard: {
          title: input.title,
          description: input.description,
          url: input.url,
          btntxt: input.btnTxt ?? '查看详情',
        },
      }),
    })

    return {
      errcode: Number(data.errcode ?? -1),
      errmsg: data.errmsg ?? '未知响应',
      msgid: data.msgid,
      invaliduser: data.invaliduser,
    }
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), WECOM_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      })

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new Error(`企业微信 API HTTP ${response.status}：${text.slice(0, 200)}`)
      }

      return (await response.json()) as T
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError')
        throw new Error(`企业微信 API 请求超时（>${WECOM_REQUEST_TIMEOUT_MS}ms）`)
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }
}
