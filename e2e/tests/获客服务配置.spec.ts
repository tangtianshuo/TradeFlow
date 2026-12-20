import { expect, test } from '@playwright/test'

import { mockAuthState } from './support/auth'

test('管理员在无站点时也可保存、清除密钥，开启 AI 前需确认', async ({ page }) => {
  await mockAuthState(page, ['growth:prospect:query', 'growth:prospect:settings'])
  const status = { mode: 'inherit', enabled: false, environment: false, revision: 0 }
  const services = ['hunter', 'tavily', 'importyeti'].map(name => ({ ...status, name, daily: 5, configured: false }))
  const replyAi = { ...status, modelReady: true }
  const writes: unknown[] = []
  await page.route('**/api/growth/prospects/options', route => route.fulfill({
    json: { code: 0, data: { sites: [], products: [], tavily: services[1], importyeti: services[2] } },
  }))
  await page.route('**/api/growth/prospect-settings**', async (route) => {
    const req = route.request()
    if (req.method() === 'PUT') {
      const input = req.postDataJSON()
      writes.push(input)
      const target = req.url().endsWith('/replyAi') ? replyAi : services[0]
      Object.assign(target, {
        mode: input.mode, revision: target.revision + 1,
        enabled: ['on', 'custom'].includes(input.mode), configured: input.mode === 'custom',
      })
    }
    await route.fulfill({ json: { code: 0, data: { services, replyAi } } })
  })
  await page.goto('/growth/prospect')
  await page.getByRole('button', { name: '服务配置' }).click()
  const hunter = page.getByRole('region', { name: 'Hunter' })
  await hunter.getByText('配置密钥').click()
  const key = hunter.getByRole('textbox').or(hunter.locator('input[type=password]'))
  await key.fill('dummy-private-key')
  await hunter.getByText('保存密钥').click()
  await expect(hunter.getByText('替换密钥')).toBeVisible()
  expect(writes[0]).toEqual({ mode: 'custom', apiKey: 'dummy-private-key', revision: 0 })
  await hunter.getByText('替换密钥').click()
  await expect(key).toHaveValue('')
  await hunter.getByText('取消').click()
  await hunter.getByText('清除并停用').click()
  await page.getByRole('button', { name: '确认变更' }).click()
  await expect(hunter.getByText('已停用')).toBeVisible()
  expect(writes[1]).toEqual({ mode: 'off', revision: 1 })
  const toggle = page.getByRole('switch', { name: 'AI 回复分析' })
  await page.getByRole('region', { name: 'AI 回复分析' }).locator('.el-switch').click()
  await expect(page.getByText('所有站点的脱敏客户回复', { exact: false })).toBeVisible()
  expect(writes).toHaveLength(2)
  await page.getByRole('button', { name: '确认变更' }).click()
  await expect(toggle).toBeChecked()
  expect(writes[2]).toEqual({ mode: 'on', revision: 0 })
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('dummy-private-key')
})

test('普通查询用户看不到服务配置', async ({ page }) => {
  await mockAuthState(page, ['growth:prospect:query'])
  await page.route('**/api/growth/prospects/options', route => route.fulfill({
    json: { code: 0, data: { sites: [], products: [] } },
  }))
  await page.goto('/growth/prospect')
  await expect(page.getByText('暂无可用站点', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: '服务配置' })).toHaveCount(0)
})
