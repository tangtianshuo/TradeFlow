/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（CRM）路由模块：销售工作台、询盘管理、客户与商机、售后与复购推荐、分单与交接设置
 */
import type { RouteRecordRaw } from 'vue-router'

export const crmRoutes: RouteRecordRaw[] = [
  {
    path: 'crm',
    name: 'Crm',
    redirect: '/crm/workbench',
    meta: { title: '客户与销售', icon: 'peoples' },
    children: [
      {
        path: 'workbench',
        name: 'CrmWorkbench',
        component: () => import('@/views/crm/workbench/index.vue'),
        meta: { title: '销售工作台', icon: 'home', permission: 'crm:inquiry:query', keepAlive: true },
      },
      {
        path: 'inquiry',
        name: 'CrmInquiry',
        component: () => import('@/views/crm/inquiry/index.vue'),
        meta: { title: '询盘管理', icon: 'operate-log', permission: 'crm:inquiry:query', keepAlive: true },
      },
      {
        path: 'account',
        name: 'CrmAccount',
        component: () => import('@/views/crm/account/index.vue'),
        meta: { title: '客户与商机', icon: 'user', permission: 'crm:account:query', keepAlive: true },
      },
      {
        path: 'lifecycle',
        name: 'CrmLifecycle',
        component: () => import('@/views/crm/lifecycle/index.vue'),
        meta: { title: '售后与复购推荐', icon: 'product', permission: 'crm:after-sales:query', keepAlive: true },
      },
      {
        path: 'settings',
        name: 'CrmSettings',
        component: () => import('@/views/crm/settings/index.vue'),
        meta: { title: '分单与交接设置', icon: 'config', permission: 'crm:routing:manage', keepAlive: true },
      },
    ],
  },
]
