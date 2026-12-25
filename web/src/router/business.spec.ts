import { describe, expect, it, vi } from 'vitest'

import { buildMenuTree } from '@/utils/menu'

import router, { layoutChildren } from './index'

vi.mock('@/layouts/default/index.vue', () => ({ default: {} }))

describe('业务页面注册与权限', () => {
  it('五组业务页与 AI 智能对话工作台均能解析真实直链，并出现在授权菜单中', () => {
    const pages = [
      '/crm/workbench', '/crm/inquiry', '/crm/account', '/crm/lifecycle', '/crm/settings',
      '/mail/thread', '/mail/routing', '/mail/campaign', '/order/quote', '/order/sales',
      '/notification/center', '/notification/wecom', '/analytics/dashboard', '/ai/workbench',
    ]
    const paths = buildMenuTree(layoutChildren, '/', () => true).flatMap(group => group.children.map(child => child.path))
    for (const path of pages) {
      expect(router.resolve(path).name).not.toBe('NotFound')
      expect(paths).toContain(path)
    }
    const aiGroup = buildMenuTree(layoutChildren, '/', () => true).find(group => group.path === '/ai')
    expect(aiGroup?.children[0]?.path).toBe('/ai/workbench')
    expect(router.resolve('/ai/workbench').meta.permission).toBe('ai:chat:query')
  })

  it('仅订单查询权限可见销售订单，不能看到报价和看板', () => {
    const nodes = buildMenuTree(layoutChildren, '/', code => !code || code === 'order:order:query')
    expect(nodes.find(n => n.path === '/order')?.children.map(n => n.path)).toEqual(['/order/sales'])
    expect(nodes.some(n => n.path === '/analytics')).toBe(false)
    expect(router.resolve('/order/quote').meta.permission).toBe('order:quote:query')
  })
})
