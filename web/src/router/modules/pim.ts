/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）路由模块：产品类目、产品与 SKU、表格导入与图片队列、站点选品上架
 */
import type { RouteRecordRaw } from 'vue-router'

export const pimRoutes: RouteRecordRaw[] = [
  {
    path: 'pim',
    name: 'Pim',
    redirect: '/pim/product',
    meta: { title: '商品中心', icon: 'product' },
    children: [
      {
        path: 'category',
        name: 'PimCategory',
        component: () => import('@/views/pim/category/index.vue'),
        meta: { title: '产品类目', icon: 'dict', permission: 'pim:category:query', keepAlive: true },
      },
      {
        path: 'product',
        name: 'PimProduct',
        component: () => import('@/views/pim/product/index.vue'),
        meta: { title: '产品与SKU', icon: 'product', permission: 'pim:product:query', keepAlive: true },
      },
      {
        path: 'import',
        name: 'PimImport',
        component: () => import('@/views/pim/import/index.vue'),
        meta: { title: '批量导入与图片队列', icon: 'outbox', permission: 'pim:import:query', keepAlive: true },
      },
      {
        path: 'site-product',
        name: 'PimSiteProduct',
        component: () => import('@/views/pim/site-product/index.vue'),
        meta: { title: '站点选品上架', icon: 'online', permission: 'pim:site-product:query', keepAlive: true },
      },
      {
        path: 'media-asset',
        name: 'PimMediaAsset',
        component: () => import('@/views/pim/media-asset/index.vue'),
        meta: { title: '统一素材库', icon: 'dict', permission: 'pim:media:query', keepAlive: true },
      },
    ],
  },
]
