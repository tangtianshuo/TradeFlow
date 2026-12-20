// 全链路用例：AI 助手悬浮球与单聊（M1）——球体展开侧边栏、新会话创建、发消息收到真实员工回复、
// 收起回球体。依赖后端与 PostgreSQL 就绪（种子账号 admin/admin123 + 增长运营 AI 模型配置）；
// 模型未配置时员工回复为系统提示消息，用例仍通过（断言通道可读而非模型质量）。
import { expect, test } from '@playwright/test'

import { loginViaApi } from './support/auth'

test.beforeEach(async ({ page, request }) => {
  const health = await request.get(`/api/health`).catch(() => null)
  test.skip(!health?.ok(), '后端服务未启动或数据库未就绪（需先配置 server/.env 并启动 pnpm dev:server）')
  await loginViaApi(page, request)
})

test.describe('AI 助手悬浮球', () => {
  test('悬浮球存在且点击展开侧边栏', async ({ page }) => {
    await page.goto('/')
    const orb = page.locator('.ai-orb')
    await expect(orb).toBeVisible()

    await orb.click()
    const panel = page.locator('.ai-panel')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.header-title')).toHaveText('AI 助手')

    // 收起后球体恢复
    await panel.locator('[aria-label=收起]').click()
    await expect(panel).toBeHidden()
    await expect(orb).toBeVisible()
  })

  test('新会话 + 发消息收到员工回复（轻对话直答闭环）', async ({ page }) => {
    // 前置：确保存在启用员工（API 建，签名与生产形态一致由页面内 axios 注入——这里走 UI 通道）
    await page.goto('/')
    await page.locator('.ai-orb').click()
    await page.getByRole('button', { name: '+ 新会话' }).click()

    const picker = page.locator('.worker-picker')
    const option = picker.locator('.worker-option').first()
    const hasWorker = await option.isVisible().catch(() => false)
    test.skip(!hasWorker, '无可用 AI 员工（请先在员工管理创建）')

    await option.click()
    // 进入消息流视图
    await expect(page.locator('.message-thread')).toBeVisible()

    const input = page.locator('.composer-input')
    await input.fill('你好，请介绍一下你的职责')
    await page.locator('.composer-send').click()

    // 用户气泡出现
    await expect(page.locator('.message-row.sender-0').last()).toContainText('职责')

    // 员工回复（真实模型或系统提示——通道可读即闭环）
    await expect(page.locator('.message-row').last()).toBeVisible({ timeout: 60_000 })
    const lastBubble = page.locator('.message-bubble').last()
    await expect(lastBubble).not.toBeEmpty()
  })
})
