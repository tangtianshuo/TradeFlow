// 纯前端链路用例：不依赖后端服务，验证工作台首页——快捷入口按权限过滤、看板视图切换与偏好本地记忆（认证态经路由 mock 建立）
import { expect, test } from '@playwright/test'

import { mockAuthState } from './support/auth'

test.describe('工作台首页', () => {
  test('默认工作台视图：问候区与快捷入口按权限过滤', async ({ page }) => {
    await mockAuthState(page, ['pim:product:query'])
    await page.goto('/')

    // 工作台头部（问候标题，文本随时段与昵称变化，只断言区域可见）
    await expect(page.locator('.home__title')).toBeVisible()
    // 已授权入口可见、未授权入口隐藏（与菜单过滤同语义）
    await expect(page.locator('.home-card__title', { hasText: '产品与SKU' })).toBeVisible()
    await expect(page.locator('.home-card__title', { hasText: '销售工作台' })).toHaveCount(0)
    // 无经营看板权限：视图切换开关不出现
    await expect(page.locator('.el-switch')).toHaveCount(0)
  })

  test('switch 切换看板视图，刷新后保持（偏好本地记忆）', async ({ page }) => {
    await mockAuthState(page, ['pim:product:query', 'analytics:dashboard:query'])
    // 看板数据接口桩：纯前端用例不打真后端（假 token 会命中 401 整页接管）
    await page.route(
      url => url.pathname.startsWith('/api/analytics'),
      route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: null }),
      }),
    )
    await page.goto('/')

    await expect(page.locator('.el-switch')).toBeVisible()
    await page.locator('.el-switch').click()
    await expect(page.locator('.home-grid')).toBeHidden()

    // 刷新后保持看板视图（N1_HOME_VIEW 持久化）
    await page.reload()
    await expect(page.locator('.home-grid')).toBeHidden()
  })
})
