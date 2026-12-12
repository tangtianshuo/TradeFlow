/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（Order）路由模块：多版本报价管理、销售订单履约与资金毛利
 */
import type { RouteRecordRaw } from 'vue-router'

export const orderRoutes: RouteRecordRaw[] = [
  {
    path: 'order',
    name: 'Order',
    redirect: '/order/quote',
    meta: { title: '交易履约', icon: 'post' },
    children: [
      {
        path: 'quote',
        name: 'OrderQuote',
        component: () => import('@/views/order/quote/index.vue'),
        meta: { title: '报价管理', icon: 'operate-log', permission: 'order:quote:query', keepAlive: true },
      },
      {
        path: 'sales',
        name: 'OrderSales',
        component: () => import('@/views/order/sales/index.vue'),
        meta: { title: '销售订单履约', icon: 'post', permission: 'order:order:query', keepAlive: true },
      },
    ],
  },
]
