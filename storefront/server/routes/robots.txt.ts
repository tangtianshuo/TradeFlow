/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SEO Robots 服务端路由：按当前请求 Host 透传后端 /api/public/storefront/seo/robots.txt
 */

import { createError, defineEventHandler, getQuery, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'

import { useRuntimeConfig } from '#imports'
import { extractPreviewToken, normalizeSiteHost } from '~/utils/site-host'

export default defineEventHandler(async (event) => {
  const host = normalizeSiteHost(
    getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host'),
  )
  if (!host) {
    throw createError({ statusCode: 404, statusMessage: 'Site Not Found' })
  }

  const query = getQuery(event) as Record<string, string | string[] | undefined>
  const previewToken = extractPreviewToken(query)
  const config = useRuntimeConfig(event)
  const baseUrl = String(config.apiInternalBase || 'http://localhost:3000/api').replace(/\/+$/, '')
  const searchParams = new URLSearchParams({ host })
  if (previewToken) {
    searchParams.set('previewToken', previewToken)
  }

  const targetUrl = `${baseUrl}/public/storefront/seo/robots.txt?${searchParams.toString()}`
  const response = await fetch(targetUrl, {
    headers: {
      'x-forwarded-host': host,
      host,
      accept: 'text/plain, */*;q=0.8',
    },
  })

  if (!response.ok) {
    throw createError({
      statusCode: response.status === 404 ? 404 : 502,
      statusMessage: response.status === 404 ? 'Robots Not Found' : 'Failed to fetch robots.txt',
    })
  }

  const textBody = await response.text()
  setResponseStatus(event, 200)
  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  return textBody
})
