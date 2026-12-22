/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（Growth）路由模块：推广归因与链接、AI 文案草稿、GSC 搜索监测
 */
import type { RouteRecordRaw } from 'vue-router'

export const growthRoutes: RouteRecordRaw[] = [
  {
    path: 'growth',
    name: 'Growth',
    redirect: '/growth/campaign',
    meta: { title: '增长运营', icon: 'operation' },
    children: [
      {
        path: 'prospect',
        name: 'GrowthProspect',
        component: () => import('@/views/growth/prospect/index.vue'),
        meta: { title: 'AI 获客中心', icon: 'online', permission: 'growth:prospect:query' },
      },
      {
        path: 'campaign',
        name: 'GrowthCampaign',
        component: () => import('@/views/growth/campaign/index.vue'),
        meta: { title: '推广归因与链接', icon: 'operation', permission: 'growth:campaign:query', keepAlive: true },
      },
      {
        path: 'ai-draft',
        name: 'GrowthAiDraft',
        component: () => import('@/views/growth/ai-draft/index.vue'),
        meta: { title: 'AI 文案草稿', icon: 'operate-log', permission: 'growth:ai:query', keepAlive: true },
      },
      {
        path: 'gsc',
        name: 'GrowthGsc',
        component: () => import('@/views/growth/gsc/index.vue'),
        meta: { title: 'GSC 搜索监测', icon: 'online', permission: 'growth:gsc:query', keepAlive: true },
      },
      {
        path: 'board',
        name: 'GrowthBoard',
        component: () => import('@/views/growth/board/index.vue'),
        meta: { title: '获客看板', icon: 'chart', permission: 'growth:board:query' },
      },
    ],
  },
]
