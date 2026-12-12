/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（Analytics）路由模块：老板经营看板
 */
import type { RouteRecordRaw } from 'vue-router'

export const analyticsRoutes: RouteRecordRaw[] = [
  {
    path: 'analytics',
    name: 'Analytics',
    redirect: '/analytics/dashboard',
    meta: { title: '经营看板', icon: 'online' },
    children: [
      {
        path: 'dashboard',
        name: 'AnalyticsDashboard',
        component: () => import('@/views/analytics/dashboard/index.vue'),
        meta: { title: '老板经营看板', icon: 'online', permission: 'analytics:dashboard:query', keepAlive: true },
      },
    ],
  },
]
