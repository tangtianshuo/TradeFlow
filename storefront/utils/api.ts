/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront API 基础地址解析、统一响应解包与富文本安全过滤工具
 */

import type { ApiEnvelope } from '~/types/storefront'

export class StorefrontApiError extends Error {
  statusCode: number
  code?: number

  constructor(message: string, statusCode = 500, code?: number) {
    super(message)
    this.name = 'StorefrontApiError'
    this.statusCode = statusCode
    this.code = code
  }
}

/** 解包 TradeFlow 统一响应信封 `{ code, message, data }`，兼容已解包响应 */
export function unwrapApiResponse<T>(raw: ApiEnvelope<T> | T): T {
  if (raw && typeof raw === 'object' && 'code' in raw && typeof (raw as ApiEnvelope<T>).code === 'number') {
    const envelope = raw as ApiEnvelope<T>
    if (envelope.code !== 0) {
      throw new StorefrontApiError(envelope.message || 'API Error', 400, envelope.code)
    }
    return envelope.data as T
  }
  return raw as T
}

/** 从 `$fetch` / HTTP 异常中提取人类可读错误文案 */
export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object')
    return fallback
  const record = err as {
    data?: { message?: string }
    response?: { _data?: { message?: string } }
    message?: string
  }
  return (
    record.data?.message
    || record.response?._data?.message
    || record.message
    || fallback
  )
}

/** 轻量清洗 CMS 富文本 HTML，移除脚本标签与内联事件属性防止 XSS */
export function sanitizeRichTextHtml(html: string): string {
  if (!html)
    return ''
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
}

/** 外部接口异常保留 HTTP 语义，不向页面透传内部错误内容。 */
export function storefrontFailure(error: unknown) {
  const failure = error as { statusCode?: number, response?: { status?: number } } | null
  const status = failure?.response?.status ?? failure?.statusCode
  const statusCode = status && status >= 400 && status <= 599 ? status : 503
  return {
    statusCode,
    statusMessage: statusCode === 404 ? 'Not Found' : statusCode === 429 ? 'Too Many Requests' : 'Storefront Request Failed',
  }
}
