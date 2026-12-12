/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Nitro 服务端中间件：拦截携带 preview_token 的请求并强制注入禁止收录与禁止缓存响应头
 */

import { defineEventHandler, getQuery, setResponseHeader } from 'h3'

import { extractPreviewToken } from '~/utils/site-host'

export default defineEventHandler((event) => {
  const query = getQuery(event) as Record<string, string | string[] | undefined>
  const previewToken = extractPreviewToken(query)
  if (previewToken) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
  }
})
