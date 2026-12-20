// 全链路用例：AI 员工模块——侧栏分组、员工卡新增/删除闭环、派单（草稿态）与撤单闭环、
// 任务详情页回放渲染、凭据录入/删除闭环。依赖后端与 PostgreSQL 就绪（种子账号 admin/admin123）；
// 探测失败时整组自动跳过。写操作均为「新建 → 验证 → 删除」闭环，不污染种子数据。
// 浏览器 e2e 不拉起 worker 进程，任务停留在草稿态（执行由 worker 消费 Outbox，独立验收）。
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { loginViaApi } from './support/auth'
import { clickRowAction } from './support/row-actions'

// 写请求须过全局签名 Guard（真实 .env 部署形态）：从 server/.env 读密钥构造签名三件套，
// 签名串与服务端 standard-signature.scheme 同构（[method, path, body, timestamp, nonce] 换行拼接）
const SIGN_ENV = Object.fromEntries(
  readFileSync(new URL('../../server/.env', import.meta.url), 'utf8')
    .split('\n')
    .filter(line => line.includes('=') && !line.startsWith('#'))
    .map(line => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
)

function signHeaders(method: string, path: string, body: string): Record<string, string> {
  if (SIGN_ENV.SIGNATURE_ENABLED === 'false')
    return {}
  const timestamp = String(Date.now())
  const noncestr = randomBytes(16).toString('hex')
  const signString = [method, path, body, timestamp, noncestr].join('\n')
  const sign = createHmac('sha256', SIGN_ENV.SIGNATURE_SECRET).update(signString, 'utf8').digest('hex')
  return { sign, timestamp, noncestr }
}

test.beforeEach(async ({ page, request }) => {
  const health = await request.get(`/api/health`).catch(() => null)
  test.skip(!health?.ok(), '后端服务未启动或数据库未就绪（需先配置 server/.env 并启动 pnpm dev:server）')
  await loginViaApi(page, request)
})

/** 独立登录取真实 token：不依赖页面 localStorage（页面流程中可能被 401 清除），供用例内 API 调用 */
async function freshToken(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const login = await request.post('/api/system/auth/login', {
    data: { username: 'admin', password: 'admin123' },
  })
  expect(login.ok()).toBeTruthy()
  return ((await login.json()) as { data: { token: string } }).data.token
}

test.describe('AI员工', () => {
  test('侧栏 AI员工 分组展开员工管理、任务中心与凭据管理', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('menuitem', { name: 'AI员工' }).click()
    await expect(page.getByRole('menuitem', { name: '员工管理' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: '任务中心' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: '凭据管理' })).toBeVisible()
  })

  test('员工管理：新增（主人 + 授权清单）与删除闭环', async ({ page }) => {
    await page.goto('/ai/worker')

    const workerName = `端到端AI员工${Date.now() % 100000}`
    const dialog = page.locator('.el-dialog').filter({ hasText: '新增 AI 员工' })
    await page.getByRole('button', { name: '新增员工' }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByPlaceholder('如：询盘分诊员').fill(workerName)

    // 主人下拉（非过滤态 el-select：点表单项容器，弹层内选种子账号昵称；
    // 用 placeholder 文本定位——「主人」二字会命中授权清单的提示文案造成 strict violation）
    const ownerItem = dialog.locator('.el-form-item').filter({ hasText: '选择主人用户' })
    await ownerItem.locator('.el-select').click()
    await page.locator('.el-popper:visible').getByText('系统管理员').click()

    // 授权多选（选一个 AI 任务查询点后收起）
    const grantItem = dialog.locator('.el-form-item').filter({ hasText: '授权清单' })
    await grantItem.locator('.el-select').click()
    await page.getByRole('option', { name: /ai:task:query/ }).click()
    await page.keyboard.press('Escape')

    await dialog.getByRole('button', { name: '确定' }).click()

    const row = page.locator('.vxe-body--row').filter({ hasText: workerName }).first()
    await expect(row).toBeVisible()

    // 删除闭环
    await clickRowAction(page, row, '删除')
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.vxe-body--row').filter({ hasText: workerName })).toHaveCount(0)
  })

  test('任务中心：派单生成草稿任务，详情页可回放，撤单闭环', async ({ page, request }) => {
    // 先进入页面建立 UI 登录态；API 前置用独立登录 token（不依赖页面 localStorage）
    await page.goto('/ai/task')
    const token = await freshToken(request)
    const ownerResp = await request.get('/api/system/user/page?username=admin&pageNo=1&pageSize=1', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(ownerResp.ok(), `user/page=${ownerResp.status()} body=${await ownerResp.text()}`).toBeTruthy()
    const ownerBody = await ownerResp.json()
    const ownerUserId = ownerBody.data.list[0].id as string

    const createBody = JSON.stringify({
      name: `派单演练员工${Date.now() % 100000}`,
      ownerUserId,
      permissionCodes: [],
    })
    const created = await request.post('/api/ai/workers', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...signHeaders('POST', '/api/ai/workers', createBody),
      },
      data: createBody,
    })
    expect(created.ok(), `create worker=${created.status()} body=${await created.text()}`).toBeTruthy()
    const workerId = ((await created.json()) as { data: string }).data

    await page.reload()

    const taskTitle = `端到端派单${Date.now() % 100000}`
    const dialog = page.locator('.el-dialog').filter({ hasText: '派单' })
    await page.getByRole('button', { name: '派单' }).click()
    await expect(dialog).toBeVisible()

    const workerItem = dialog.locator('.el-form-item').filter({ hasText: '承接员工' })
    await workerItem.locator('.el-select').click()
    await page.locator('.el-popper:visible').getByText('派单演练员工').first().click()
    await dialog.getByPlaceholder('如：起草询盘回复').fill(taskTitle)
    await dialog.getByPlaceholder('AI 执行的主指令（越具体越好）').fill('查询今日订单并给出摘要')

    await dialog.getByRole('button', { name: '派单' }).click()

    // 草稿任务行出现（worker 未启动，停留草稿态）
    const row = page.locator('.vxe-body--row').filter({ hasText: taskTitle }).first()
    await expect(row).toBeVisible()
    await expect(row).toContainText('草稿')

    // 详情页：概览与回放时间线渲染
    await clickRowAction(page, row, '详情')
    await expect(page.getByText('执行过程回放（事件流）')).toBeVisible()
    await expect(page).toHaveURL(/\/ai\/task\//)

    // 回到任务中心撤单闭环
    await page.goto('/ai/task')
    const draftRow = page.locator('.vxe-body--row').filter({ hasText: taskTitle }).first()
    await clickRowAction(page, draftRow, '撤单')
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(draftRow).toContainText('已取消')

    // 清理：软删演练员工（写方法带签名头）
    const deletePath = `/api/ai/workers/${workerId}`
    await request.delete(deletePath, {
      headers: {
        Authorization: `Bearer ${token}`,
        ...signHeaders('DELETE', deletePath, ''),
      },
    })
  })

  test('凭据管理：录入（加密落库）与删除闭环', async ({ page, request }) => {
    // 先进入页面建立 UI 登录态；API 前置用独立登录 token（不依赖页面 localStorage）
    await page.goto('/ai/credential')
    const token = await freshToken(request)
    const ownerResp = await request.get('/api/system/user/page?username=admin&pageNo=1&pageSize=1', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(ownerResp.ok(), `user/page=${ownerResp.status()} body=${await ownerResp.text()}`).toBeTruthy()
    const ownerUserId = ((await ownerResp.json()) as { data: { list: { id: string }[] } }).data.list[0].id
    const createBody = JSON.stringify({
      name: `凭据演练员工${Date.now() % 100000}`,
      ownerUserId,
      permissionCodes: [],
    })
    const created = await request.post('/api/ai/workers', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...signHeaders('POST', '/api/ai/workers', createBody),
      },
      data: createBody,
    })
    expect(created.ok(), `create worker=${created.status()} body=${await created.text()}`).toBeTruthy()
    const workerId = ((await created.json()) as { data: string }).data

    await page.reload()

    const platform = `e2e_platform_${Date.now() % 100000}`
    const dialog = page.locator('.el-dialog').filter({ hasText: '录入凭据' })
    await page.getByRole('button', { name: '录入凭据' }).click()
    await expect(dialog).toBeVisible()

    const workerItem = dialog.locator('.el-form-item').filter({ hasText: '归属员工' })
    await workerItem.locator('.el-select').click()
    await page.locator('.el-popper:visible').getByText('凭据演练员工').first().click()
    await dialog.getByPlaceholder('如 alibaba_intl（小写下划线）').fill(platform)

    await dialog.getByRole('button', { name: '确定' }).click()

    const row = page.locator('.vxe-body--row').filter({ hasText: platform }).first()
    await expect(row).toBeVisible()

    // 删除闭环
    await clickRowAction(page, row, '删除')
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.vxe-body--row').filter({ hasText: platform })).toHaveCount(0)

    // 清理演练员工（写方法带签名头）
    const deletePath = `/api/ai/workers/${workerId}`
    await request.delete(deletePath, {
      headers: {
        Authorization: `Bearer ${token}`,
        ...signHeaders('DELETE', deletePath, ''),
      },
    })
  })
})
