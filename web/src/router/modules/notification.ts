/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（Notification）路由模块：站内待办中心与企业微信自建应用通知配置
 */
import type { RouteRecordRaw } from 'vue-router'

export const notificationRoutes: RouteRecordRaw[] = [
  {
    path: 'notification',
    name: 'Notification',
    redirect: '/notification/center',
    meta: { title: '消息通知', icon: 'operate-log' },
    children: [
      {
        path: 'center',
        name: 'NotificationCenter',
        component: () => import('@/views/notification/center/index.vue'),
        meta: { title: '站内待办中心', icon: 'operate-log', keepAlive: true },
      },
      {
        path: 'wecom',
        name: 'NotificationWecom',
        component: () => import('@/views/notification/wecom/index.vue'),
        meta: { title: '企业微信通知配置', icon: 'config', permission: 'notification:channel:query', keepAlive: true },
      },
    ],
  },
]
