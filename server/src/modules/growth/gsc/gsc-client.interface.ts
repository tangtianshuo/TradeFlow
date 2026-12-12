/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 客户端抽象接口与 Google Search Console API 默认 HTTP 实现（支持依赖注入打桩测试）
 */
import { Injectable } from '@nestjs/common'
import { createSign } from 'node:crypto'

import { GROWTH_GSC_AUTH_TYPE } from '../growth.constants'

export const GSC_CLIENT = Symbol('GSC_CLIENT')

export interface GscPageMetricRow {
  metricDate: string
  pageUrl: string
  impressions: number
  clicks: number
  ctr: number
  avgPosition: number
  indexStatus?: string | null
}

export interface GscFetchOptions {
  propertyUri: string
  authType: number
  credentialsPlain: string
  startDate: string
  endDate: string
}

export interface GscClient {
  fetchPageMetrics(options: GscFetchOptions): Promise<GscPageMetricRow[]>
}

const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const GSC_REQUEST_TIMEOUT_MS = 20_000

interface ServiceAccountPayload {
  client_email?: string
  private_key?: string
  token_uri?: string
}

interface OAuthRefreshPayload {
  client_id?: string
  client_secret?: string
  refresh_token?: string
}

interface SearchAnalyticsApiResponse {
  rows?: {
    keys?: string[]
    clicks?: number
    impressions?: number
    ctr?: number
    position?: number
  }[]
}

@Injectable()
export class DefaultGscClient implements GscClient {
  async fetchPageMetrics(options: GscFetchOptions): Promise<GscPageMetricRow[]> {
    const accessToken = await this.resolveAccessToken(options.authType, options.credentialsPlain)
    const encodedSite = encodeURIComponent(options.propertyUri)
    const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), GSC_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          startDate: options.startDate,
          endDate: options.endDate,
          dimensions: ['page', 'date'],
          rowLimit: 5000,
        }),
      })

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new Error(`GSC API 响应异常（HTTP ${response.status}）：${text.slice(0, 200)}`)
      }

      const data = (await response.json()) as SearchAnalyticsApiResponse
      const rows = Array.isArray(data.rows) ? data.rows : []

      return rows
        .filter(row => Array.isArray(row.keys) && row.keys.length >= 2)
        .map(row => ({
          pageUrl: row.keys![0],
          metricDate: row.keys![1],
          clicks: Number(row.clicks ?? 0),
          impressions: Number(row.impressions ?? 0),
          ctr: Number(row.ctr ?? 0),
          avgPosition: Number(row.position ?? 0),
          indexStatus: null,
        }))
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError')
        throw new Error(`GSC API 请求超时（>${GSC_REQUEST_TIMEOUT_MS}ms）`)
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }

  private async resolveAccessToken(authType: number, credentialsPlain: string): Promise<string> {
    let parsed: unknown
    try {
      parsed = JSON.parse(credentialsPlain)
    }
    catch {
      throw new Error('GSC 凭据不是合法 JSON 格式')
    }

    if (!parsed || typeof parsed !== 'object')
      throw new Error('GSC 凭据内容格式非法')

    if (authType === GROWTH_GSC_AUTH_TYPE.SERVICE_ACCOUNT_JSON)
      return this.exchangeServiceAccountToken(parsed)

    return this.exchangeOAuthRefreshToken(parsed)
  }

  private async exchangeOAuthRefreshToken(payload: OAuthRefreshPayload): Promise<string> {
    if (!payload.client_id || !payload.client_secret || !payload.refresh_token)
      throw new Error('OAuth 凭据缺少 client_id / client_secret / refresh_token')

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: payload.client_id,
      client_secret: payload.client_secret,
      refresh_token: payload.refresh_token,
    })

    const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })

    if (!response.ok)
      throw new Error(`GSC OAuth 换取访问令牌失败（HTTP ${response.status}）`)

    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token)
      throw new Error('GSC OAuth 响应缺少 access_token')

    return data.access_token
  }

  private async exchangeServiceAccountToken(payload: ServiceAccountPayload): Promise<string> {
    if (!payload.client_email || !payload.private_key)
      throw new Error('Service Account 凭据缺少 client_email 或 private_key')

    const tokenUri = payload.token_uri?.trim() ? payload.token_uri : GOOGLE_TOKEN_ENDPOINT
    const nowSec = Math.floor(Date.now() / 1000)

    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
    const claimSet = Buffer.from(
      JSON.stringify({
        iss: payload.client_email,
        scope: GSC_SCOPE,
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    ).toString('base64url')

    const signingInput = `${header}.${claimSet}`
    const signer = createSign('RSA-SHA256')
    signer.update(signingInput)
    const signature = signer.sign(payload.private_key, 'base64url')

    const assertion = `${signingInput}.${signature}`
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    })

    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })

    if (!response.ok)
      throw new Error(`GSC Service Account 鉴权失败（HTTP ${response.status}）`)

    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token)
      throw new Error('GSC Service Account 响应缺少 access_token')

    return data.access_token
  }
}
