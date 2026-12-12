// 纯前端链路用例：异步任务队列（Outbox）运维页——无权直链 404、PAUSE_OUTBOUND 横幅、
// 状态统计卡片、N1Table 任务列表、UNKNOWN 任务高风险重放二次确认、取消必填原因校验（认证态与接口均由 route mock 接管）
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { mockAuthState } from './support/auth'
import { clickRowAction } from './support/row-actions'

const OUTBOX_PERMISSIONS = [
  'system:outbox:query',
  'system:outbox:replay',
  'system:outbox:cancel',
]

interface MockOutboxTask {
  id: string
  taskType: string
  idempotencyKey: string
  connectionKey: string | null
  isOutbound: boolean
  status: number
  attempts: number
  maxAttempts: number
  nextRunAt: number
  leaseOwner: string | null
  leaseUntil: number | null
  lastError: string | null
  resolvedAt: number | null
  createTime: number
}

function buildSeedTasks(): MockOutboxTask[] {
  const now = Date.UTC(2026, 11, 11, 8, 0, 0)
  return [
    {
      id: 'task-unknown-1',
      taskType: 'mail.smtp.send',
      idempotencyKey: 'idem-unknown-001',
      connectionKey: 'mailbox:mb-us-01',
      isOutbound: true,
      status: 4, // UNKNOWN
      attempts: 2,
      maxAttempts: 5,
      nextRunAt: now + 60_000,
      leaseOwner: 'worker-1',
      leaseUntil: null,
      lastError: 'SMTP socket hang up after DATA command',
      resolvedAt: null,
      createTime: now - 300_000,
    },
    {
      id: 'task-dead-1',
      taskType: 'cms.dns.verify',
      idempotencyKey: 'idem-dead-002',
      connectionKey: null,
      isOutbound: false,
      status: 5, // DEAD
      attempts: 5,
      maxAttempts: 5,
      nextRunAt: now,
      leaseOwner: null,
      leaseUntil: null,
      lastError: 'DNS TXT record mismatch',
      resolvedAt: null,
      createTime: now - 600_000,
    },
    {
      id: 'task-ok-1',
      taskType: 'pim.media.transfer',
      idempotencyKey: 'idem-ok-003',
      connectionKey: 'oss:bucket-prod',
      isOutbound: false,
      status: 2, // SUCCEEDED
      attempts: 1,
      maxAttempts: 3,
      nextRunAt: now - 120_000,
      leaseOwner: null,
      leaseUntil: null,
      lastError: null,
      resolvedAt: now - 100_000,
      createTime: now - 900_000,
    },
  ]
}

async function clickOutboxRowAction(
  page: Page,
  rowText: string,
  actionName: string,
): Promise<void> {
  const table = page.locator('.table-card .vxe-table')
  const mainRow = table.locator('.vxe-table--main-wrapper .vxe-body--row').filter({ hasText: rowText }).first()
  await expect(mainRow).toBeVisible()
  const rowid = await mainRow.getAttribute('rowid')
  const fixedRow = rowid
    ? table.locator(`.vxe-table--fixed-right-wrapper .vxe-body--row[rowid="${rowid}"]`)
    : mainRow
  const targetRow = (await fixedRow.isVisible().catch(() => false)) ? fixedRow : mainRow
  await clickRowAction(page, targetRow, actionName)
}

async function setupOutboxRoutes(
  page: Page,
  options: {
    pauseOutbound?: boolean
    tasks?: MockOutboxTask[]
    onReplay?: (id: string) => void
    onCancel?: (id: string, reason: string) => void
  } = {},
): Promise<void> {
  const tasks = options.tasks ?? buildSeedTasks()
  const pauseOutbound = options.pauseOutbound ?? true

  await page.route(url => url.pathname.startsWith('/api/system/outbox/'), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method().toUpperCase()

    if (url.pathname === '/api/system/outbox/status' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            pauseOutbound,
            counts: {
              pending: 3,
              processing: 1,
              unknown: 2,
              dead: 4,
              succeeded24h: 18,
              cancelled24h: 1,
            },
            oldestPendingAt: Date.UTC(2026, 11, 11, 7, 45, 0),
            oldestExceptionAt: Date.UTC(2026, 11, 11, 7, 30, 0),
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/system/outbox/tasks' && method === 'GET') {
      const statusParam = url.searchParams.get('status')
      const filtered = statusParam !== null && statusParam !== ''
        ? tasks.filter(t => String(t.status) === statusParam)
        : tasks
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: { list: filtered, total: filtered.length },
        }),
      })
      return
    }

    const replayMatch = url.pathname.match(/^\/api\/system\/outbox\/tasks\/([^/]+)\/replay$/)
    if (replayMatch && method === 'POST') {
      options.onReplay?.(replayMatch[1])
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: null }),
      })
      return
    }

    const cancelMatch = url.pathname.match(/^\/api\/system\/outbox\/tasks\/([^/]+)\/cancel$/)
    if (cancelMatch && method === 'POST') {
      const body = req.postDataJSON() as { reason?: string } | null
      options.onCancel?.(cancelMatch[1], body?.reason ?? '')
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: null }),
      })
      return
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: null }),
    })
  })
}

test.describe('异步任务队列', () => {
  test('无 system:outbox:query 权限时直链 /system/outbox 跳 404', async ({ page }) => {
    await mockAuthState(page, ['demo:product:query'])
    await page.goto('/system/outbox')

    await expect(page.getByText('404')).toBeVisible()
    await expect(page.getByText('页面不存在或已被移除')).toBeVisible()
  })

  test('有权限时展示 PAUSE_OUTBOUND 暂停横幅、状态统计卡片与 N1Table 任务列表', async ({ page }) => {
    await mockAuthState(page, OUTBOX_PERMISSIONS)
    await setupOutboxRoutes(page, { pauseOutbound: true })

    await page.goto('/system/outbox')

    // PAUSE_OUTBOUND 暂停状态横幅
    const pauseBanner = page.locator('.pause-banner')
    await expect(pauseBanner).toBeVisible()
    await expect(pauseBanner).toContainText('对外投递已暂停（WORKER_PAUSE_OUTBOUND = true）')
    await expect(pauseBanner).toContainText('isOutbound=true')

    // 状态元信息栏
    const metaBar = page.locator('.status-meta-bar')
    await expect(metaBar).toContainText('已暂停')
    await expect(metaBar).toContainText('24h 完成：18')
    await expect(metaBar).toContainText('24h 取消：1')

    // 四个状态统计卡片
    const assertCard = async (label: string, code: string, count: string): Promise<void> => {
      const card: Locator = page.locator('.stat-card').filter({ hasText: label })
      await expect(card).toBeVisible()
      await expect(card).toContainText(code)
      await expect(card.locator('.stat-value')).toHaveText(count)
    }
    await assertCard('待执行', 'PENDING', '3')
    await assertCard('执行中', 'PROCESSING', '1')
    await assertCard('结果未知', 'UNKNOWN', '2')
    await assertCard('死信队列', 'DEAD', '4')

    // N1Table 任务列表行渲染
    const mainRows = page.locator('.vxe-table--main-wrapper .vxe-body--row')
    await expect(mainRows.filter({ hasText: 'mail.smtp.send' })).toContainText('结果未知')
    await expect(mainRows.filter({ hasText: 'cms.dns.verify' })).toContainText('死信队列')
    await expect(mainRows.filter({ hasText: 'pim.media.transfer' })).toContainText('已完成')
  })

  test('重放 UNKNOWN 任务弹出二次确认警告弹窗，取消弹出必填原因校验弹窗', async ({ page }) => {
    const replayedIds: string[] = []
    const cancelledRecords: { id: string; reason: string }[] = []

    await mockAuthState(page, OUTBOX_PERMISSIONS)
    await setupOutboxRoutes(page, {
      onReplay: id => replayedIds.push(id),
      onCancel: (id, reason) => cancelledRecords.push({ id, reason }),
    })

    await page.goto('/system/outbox')

    // 1. 点击 UNKNOWN 任务「重放」：弹出高风险二次确认警告弹窗
    await clickOutboxRowAction(page, 'idem-unknown-001', '重放')
    const replayBox = page.locator('.el-message-box')
    await expect(replayBox).toBeVisible()
    await expect(replayBox).toContainText('高风险操作确认')
    await expect(replayBox).toContainText('UNKNOWN')
    await expect(replayBox).toContainText('重放前请确认外部系统未收到重复请求后再重放')
    await replayBox.getByRole('button', { name: '确认外部未投递并重放' }).click()
    await expect(page.locator('.el-message').getByText('已加入重放队列')).toBeVisible()
    expect(replayedIds).toEqual(['task-unknown-1'])

    // 2. 点击 UNKNOWN 任务「取消」：弹出必填原因校验弹窗
    await clickOutboxRowAction(page, 'idem-unknown-001', '取消')
    const cancelDialog = page.locator('.el-dialog').filter({ hasText: '取消异步任务' })
    await expect(cancelDialog).toBeVisible()
    await expect(cancelDialog).toContainText('即将取消任务「mail.smtp.send」（idem-unknown-001）')

    // 空原因直接提交触发必填校验提示，不发送取消请求
    await cancelDialog.getByRole('button', { name: '确认取消任务' }).click()
    await expect(cancelDialog.getByText('请填写取消原因')).toBeVisible()
    expect(cancelledRecords).toHaveLength(0)

    // 填写取消原因后提交成功
    await cancelDialog
      .getByPlaceholder('例如：冷备恢复演练清理历史待发邮件 / 外部系统已人工处理')
      .fill('演练核销外部状态未知任务')
    await cancelDialog.getByRole('button', { name: '确认取消任务' }).click()
    await expect(cancelDialog).toBeHidden()
    await expect(page.locator('.el-message').getByText('任务已取消')).toBeVisible()
    expect(cancelledRecords).toEqual([
      { id: 'task-unknown-1', reason: '演练核销外部状态未知任务' },
    ])
  })
})
