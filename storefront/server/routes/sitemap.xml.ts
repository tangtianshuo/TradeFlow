/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SEO Sitemap 服务端路由：按当前请求 Host 透传后端 /api/public/storefront/seo/sitemap.xml
 */

import { createError, defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'

import { useRuntimeConfig } from '#imports'
import { normalizeSiteHost } from '~/utils/site-host'

export default defineEventHandler(async (event) => {
  const host = normalizeSiteHost(
    getRequestHeader(event, 'x-forwarded-host') || getRequestHeader(event, 'host'),
  )
  if (!host) {
    throw createError({ statusCode: 404, statusMessage: 'Site Not Found' })
  }

  const config = useRuntimeConfig(event)
  const baseUrl = String(config.apiInternalBase || 'http://localhost:3000/api').replace(/\/+$/, '')
  const targetUrl = `${baseUrl}/public/storefront/seo/sitemap.xml?host=${encodeURIComponent(host)}`

  const response = await fetch(targetUrl, {
    headers: {
      'x-forwarded-host': host,
      host,
      accept: 'application/xml, text/xml;q=0.9, */*;q=0.8',
    },
  })

  if (!response.ok) {
    throw createError({
      statusCode: response.status === 404 ? 404 : 502,
      statusMessage: response.status === 404 ? 'Sitemap Not Found' : 'Failed to fetch sitemap',
    })
  }

  const xmlBody = await response.text()
  setResponseStatus(event, 200)
  setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  return xmlBody
})
