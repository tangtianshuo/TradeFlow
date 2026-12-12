/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 全局路由中间件：每次路由进入前解析站点上下文并处理 404 / 301 重定向与预览态响应头
 */

import { defineNuxtRouteMiddleware } from '#imports'
import { resolveStorefrontForRoute } from '~/composables/useStorefrontContext'

export default defineNuxtRouteMiddleware(async (to) => {
  return await resolveStorefrontForRoute(to)
})
