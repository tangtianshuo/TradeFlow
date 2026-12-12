/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（Mail）路由模块：业务邮件线程、邮箱路由与认领、授权群发与抑制
 */
import type { RouteRecordRaw } from 'vue-router'

export const mailRoutes: RouteRecordRaw[] = [
  {
    path: 'mail',
    name: 'Mail',
    redirect: '/mail/thread',
    meta: { title: '邮件中心', icon: 'outbox' },
    children: [
      {
        path: 'thread',
        name: 'MailThread',
        component: () => import('@/views/mail/thread/index.vue'),
        meta: { title: '业务邮件线程', icon: 'operate-log', permission: 'mail:message:query', keepAlive: true },
      },
      {
        path: 'routing',
        name: 'MailRouting',
        component: () => import('@/views/mail/routing/index.vue'),
        meta: { title: '邮箱路由与认领', icon: 'online', permission: 'mail:mailbox:query', keepAlive: true },
      },
      {
        path: 'campaign',
        name: 'MailCampaign',
        component: () => import('@/views/mail/campaign/index.vue'),
        meta: { title: '授权群发与抑制', icon: 'outbox', permission: 'mail:campaign:query', keepAlive: true },
      },
    ],
  },
]
