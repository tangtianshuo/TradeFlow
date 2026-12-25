/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（CMS）路由模块：站群运维总览、双语页面与区块编排、模板与产品集合
 */
import type { RouteRecordRaw } from 'vue-router'

export const cmsRoutes: RouteRecordRaw[] = [
  {
    path: 'cms',
    name: 'Cms',
    redirect: '/cms/site',
    meta: { title: '站群管理', icon: 'online' },
    children: [
      {
        path: 'site',
        name: 'CmsSite',
        component: () => import('@/views/cms/site/index.vue'),
        meta: { title: '站群运维总览', icon: 'online', permission: 'cms:site:query', keepAlive: true },
      },
      {
        path: 'page',
        name: 'CmsPage',
        component: () => import('@/views/cms/page/index.vue'),
        meta: { title: '页面与区块编排', icon: 'operate-log', permission: 'cms:page:query', keepAlive: true },
      },
      {
        path: 'category',
        name: 'CmsSiteCategory',
        component: () => import('@/views/cms/category/index.vue'),
        meta: { title: '站点分类树', icon: 'dict', permission: 'cms:category:query', keepAlive: true },
      },
      {
        path: 'external-link',
        name: 'CmsExternalLink',
        component: () => import('@/views/cms/external-link/index.vue'),
        meta: { title: '站点商品外链', icon: 'online', permission: 'pim:site-product:query', keepAlive: true },
      },
      {
        path: 'template',
        name: 'CmsTemplate',
        component: () => import('@/views/cms/template/index.vue'),
        meta: { title: '模板与产品集合', icon: 'dict', permission: 'cms:template:query', keepAlive: true },
      },
    ],
  },
]
