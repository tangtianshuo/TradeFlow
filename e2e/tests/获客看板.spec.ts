import { expect, test, type Page } from '@playwright/test'

import { mockAuthState } from './support/auth'

/** 构造贴合获客看板 VO 形态的 mock 载荷（§六契约；滚动 12 月窗口全量字段） */
function buildOverview() {
  const months = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  const syncedAt = Date.parse('2026-12-20T08:30:00+08:00')
  const attribution = '数据来源：英国 Find a Tender、德国 BMI 等，按 OGL / CC0 许可发布'
  return {
    meta: {
      windowStart: '2025-12-01',
      windowEnd: '2026-11-30',
      dataStatus: 'ok',
      lastSyncedAt: syncedAt,
      attribution,
      license: [{ name: 'OGL 3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/', publisher: 'Crown' }],
      snapshotVersion: 'snap-20261220',
      sources: [
        { sourceCode: 'ocp-gb-fts', label: '英国 Find a Tender', countryLabel: 'GB', countryName: '英国', license: 'OGL 3.0', windowRows: 5200, syncStatus: 'success', lastSyncedAt: syncedAt },
        { sourceCode: 'ocp-de-bmi', label: '德国 BMI', countryLabel: 'DE', countryName: '德国', license: 'CC0 1.0', windowRows: 21000, syncStatus: 'success', lastSyncedAt: syncedAt },
      ],
    },
    kpi: {
      processTotal: { value: 319000, note: '近 12 月采购流程总数', excludedNoDate: { count: 4100, pct: 0.013 } },
      qualifyingPool: { value: 44196, note: '有分类码且清洗后金额大于 0' },
      awardTotal: { value: 254000, note: '全来源口径 · 授标 / 流程比 79.6%' },
      amountPool: { primary: { currency: 'EUR', total: 81200000000 }, currencyCount: 3, missingPct: 0.274, note: '主币种为金额最大的币种' },
      activeBuyers: { value: 39800, note: '流程级名称聚合 · 未做实体归并' },
      filteredSuppliers: { value: 5100, note: '已滤 natural person / --- / 空名占位' },
    },
    monthlyTrend: {
      months,
      series: [
        { sourceCode: 'ocp-gb-fts', label: '英国 Find a Tender', values: months.map((_, i) => 400 + i * 10) },
        { sourceCode: 'ocp-de-bmi', label: '德国 BMI', values: months.map((_, i) => 1600 + i * 20) },
      ],
      total: months.map((_, i) => 2000 + i * 30),
      excludedNoDate: { count: 4100, pct: 0.013 },
    },
    awardTrend: { months, values: months.map((_, i) => 1500 + i * 25) },
    categoryRank: [
      // category_month 行不产授标数（授标环独立于品类维度），awardCount 为契约预留恒 0，勿填非零值失真
      { dimKey: 'CPV:33', scheme: 'CPV', division: '33', processCount: 42000, awardCount: 0, mom: { pct: 0.24, dir: 'up', basis: '近 3 月 vs 前 3 月' }, sampleCodes: ['33190000'] },
      { dimKey: 'CPV:72', scheme: 'CPV', division: '72', processCount: 28000, awardCount: 0, mom: { pct: -0.08, dir: 'down', basis: '近 3 月 vs 前 3 月' }, sampleCodes: ['72260000'] },
    ],
    heatmap: {
      rows: [{ key: 'CPV:33' }],
      cols: [
        { code: 'GB', label: '英国', countryLabel: 'GB' },
        { code: 'DE', label: '德国', countryLabel: 'DE' },
      ],
      cells: [
        { rowKey: 'CPV:33', colCode: 'GB', count: 12000, rowShare: 0.4 },
        { rowKey: 'CPV:33', colCode: 'DE', count: 18000, rowShare: 0.6 },
      ],
      mode: 'rowShare',
    },
    buyerTop: [
      { name: 'NHS England', processCount: 5200, recent3mCount: 1300, lastActivityMonth: '2026-11' },
      { name: 'Bundesamt für Wirtschaft', processCount: 3100, recent3mCount: 900, lastActivityMonth: '2026-10' },
    ],
    supplierTop: [
      { name: 'Bauunternehmen Demo GmbH', awardCount: 800, recent3mCount: 200, lastActivityMonth: '2026-11' },
    ],
    currencyAmount: [
      { currency: 'EUR', amount: 61000000000, awardCount: 150000, missingPct: 0.32 },
      { currency: 'GBP', amount: 12000000000, awardCount: 90000, missingPct: 0.12 },
    ],
    health: [
      { sourceCode: 'ocp-gb-fts', label: '英国 Find a Tender', countryLabel: 'GB', status: 'good', lastSyncAt: syncedAt, windowRows: 5200, amountMissingPct: 0.12, license: 'OGL 3.0', snapshotVersion: 'snap-20261220' },
      { sourceCode: 'ocp-de-bmi', label: '德国 BMI', countryLabel: 'DE', status: 'stale', lastSyncAt: syncedAt - 49 * 3600_000, windowRows: 21000, amountMissingPct: 0.948, license: 'CC0 1.0', snapshotVersion: 'snap-20261220' },
    ],
    scopeNote: '授标与供应商维度为窗口内全来源聚合（检索契约不支持按来源过滤），买方为流程级名称聚合未归并，供应商已过滤占位实体',
    notices: ['预算为公告口径非成交金额', '分类码覆盖率约 74%', '不同币种金额不可加总'],
  }
}

function buildDrill() {
  const attribution = '数据来源：英国 Find a Tender、德国 BMI 等，按 OGL / CC0 许可发布'
  return {
    meta: { attribution, license: [{ name: 'OGL 3.0', url: null, publisher: 'Crown' }], snapshotVersion: 'snap-20261220' },
    pagination: { cursor: null, hasMore: false, pageSize: 20 },
    snapshotTotal: 44196,
    list: [
      {
        id: 'p1',
        ocid: 'ocds-abc123-0001',
        title: 'Supply of medical imaging equipment',
        buyerName: 'NHS England',
        stage: 'tender',
        processDate: Date.now() - 3600_000,
        amount: 1200000,
        currency: 'GBP',
        mainScheme: 'CPV',
        mainCode: '33120000',
        sourceCode: 'ocp-gb-fts',
        sourceLabel: '英国 Find a Tender',
        sourceUrl: 'https://www.find-tender.service.gov.uk/Notice/0001',
      },
      {
        id: 'p2',
        ocid: 'ocds-abc123-0002',
        title: 'IT services framework',
        buyerName: 'Bundesamt für Wirtschaft',
        stage: 'award',
        processDate: Date.now() - 7200_000,
        amount: null,
        currency: null,
        mainScheme: 'CPV',
        mainCode: '72260000',
        sourceCode: 'ocp-gb-cf',
        sourceLabel: '英国 Contracts Finder',
        sourceUrl: null,
      },
    ],
    notices: ['预算非成交口径'],
  }
}

function buildSyncStatus() {
  const syncedAt = Date.parse('2026-12-20T08:30:00+08:00')
  const attribution = '数据来源：英国 Find a Tender、德国 BMI 等，按 OGL / CC0 许可发布'
  return {
    configured: true,
    windowStart: '2025-12-01',
    windowEnd: '2026-11-30',
    sources: [
      { sourceCode: 'ocp-gb-fts', syncKind: 'process', lastStatus: 'success', lastSyncedAt: syncedAt, lastDurationMs: 830000, fetchedRows: 5200, aggregatedRows: 480, errorMessage: null, rateLimitedResetAt: null, running: false },
      { sourceCode: 'ALL', syncKind: 'awards', lastStatus: 'success', lastSyncedAt: syncedAt, lastDurationMs: 2500000, fetchedRows: 254000, aggregatedRows: 96, errorMessage: null, rateLimitedResetAt: null, running: false },
    ],
    attribution,
    license: [{ name: 'OGL 3.0', url: null, publisher: 'Crown' }],
    snapshotVersion: 'snap-20261220',
  }
}

/** 统一挂 board 四接口的 mock（记录 overview / sync 请求供联动与触发断言） */
async function mockBoardRoutes(
  page: Page,
  options: { syncConfigured?: boolean } = {},
): Promise<{ overviewUrls: string[], syncPayloads: unknown[] }> {
  const overviewUrls: string[] = []
  const syncPayloads: unknown[] = []
  await page.route('**/api/growth/board/overview**', (route) => {
    overviewUrls.push(route.request().url())
    void route.fulfill({ json: { code: 0, data: buildOverview() } })
  })
  await page.route('**/api/growth/board/drill**', route => route.fulfill({ json: { code: 0, data: buildDrill() } }))
  await page.route('**/api/growth/board/sync-status', route => route.fulfill({
    json: { code: 0, data: options.syncConfigured === false ? { ...buildSyncStatus(), configured: false } : buildSyncStatus() },
  }))
  await page.route('**/api/growth/board/sync', (route) => {
    syncPayloads.push(route.request().postDataJSON())
    void route.fulfill({
      json: {
        code: 0,
        data: {
          tasks: [
            { taskId: 't1', sourceCode: 'ocp-gb-fts', syncKind: 'process', idempotencyKey: 'growth:board:sync:ocp-gb-fts:20261220', deduplicated: false },
          ],
        },
      },
    })
  })
  return { overviewUrls, syncPayloads }
}

test('有权用户可见图表 canvas、数据截至角标与 KPI 数值', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query'])
  await mockBoardRoutes(page)
  await page.goto('/growth/board')
  // 图表 canvas 实际渲染（jsdom 外的真渲染验证）
  await expect(page.locator('.growth-board canvas').first()).toBeVisible()
  // 数据截至角标常显（§八 #1）
  await expect(page.getByTestId('data-cutoff')).toContainText('数据截至')
  // KPI 数值（formatBoardCount 紧凑口径）
  await expect(page.getByText('31.9 万', { exact: true })).toBeVisible()
  await expect(page.getByText('核心获客池 4.4 万').first()).toBeVisible()
})

test('署名页脚常显（许可硬义务）', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query'])
  await mockBoardRoutes(page)
  await page.goto('/growth/board')
  await expect(page.getByTestId('board-footer')).toContainText('Find a Tender')
  await expect(page.getByTestId('board-footer')).toContainText('OGL 3.0')
  await expect(page.getByTestId('board-footer')).toContainText('snap-20261220')
})

test('仅查询权限看不到立即同步按钮', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query'])
  await mockBoardRoutes(page)
  await page.goto('/growth/board')
  await expect(page.getByTestId('data-cutoff')).toBeVisible()
  await expect(page.getByTestId('sync-button')).toHaveCount(0)
})

test('具同步权限可触发并收到入队回执', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query', 'growth:board:sync'])
  const { syncPayloads } = await mockBoardRoutes(page)
  await page.goto('/growth/board')
  const syncButton = page.getByTestId('sync-button')
  await expect(syncButton).toBeVisible()
  await syncButton.click()
  await expect(page.getByText('已加入同步队列')).toBeVisible()
  expect(syncPayloads).toHaveLength(1)
  expect(syncPayloads[0]).toEqual({})
})

test('时间窗与来源筛选联动携带 months / sources 参数', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query'])
  const { overviewUrls } = await mockBoardRoutes(page)
  await page.goto('/growth/board')
  // 等 overview 载荷落地（canvas 由 monthlyTrend 数据渲染，避免与 data-cutoff 的同步可见断言竞态）
  await expect(page.locator('.growth-board canvas').first()).toBeVisible()
  // 首查默认 12 月窗口
  expect(overviewUrls[0]).toContain('months=12')

  // 切时间窗 → months=3（300ms 防抖后重查）
  await page.getByText('近 3 月', { exact: true }).click()
  await expect.poll(() => overviewUrls.at(-1)).toContain('months=3')

  // 来源多选 → sources 携带所选 dataset code
  await page.locator('.board-header__sources').click()
  await page.getByRole('option', { name: /英国 Find a Tender/ }).click()
  await expect.poll(() => overviewUrls.at(-1)).toContain('months=3')
  await expect.poll(() => overviewUrls.at(-1)).toContain('sources=ocp-gb-fts')
})

test('动态明细失败降级为「动态明细暂不可用」而非空态，快照图表不受影响', async ({ page }) => {
  await mockAuthState(page, ['growth:board:query'])
  await mockBoardRoutes(page)
  // 后注册的路由优先生效：drill 通道故障（业务码非 0），overview 快照照常返回
  await page.route('**/api/growth/board/drill**', route =>
    route.fulfill({ json: { code: 500400003, message: '明细实时检索暂不可用（平台限流或故障），请稍后重试' } }))
  await page.goto('/growth/board')
  await expect(page.getByText('动态明细暂不可用，快照图表不受影响')).toBeVisible()
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  // 快照图表不受影响：canvas 正常渲染
  await expect(page.locator('.growth-board canvas').first()).toBeVisible()
})

test('无权用户菜单不出现获客看板入口', async ({ page }) => {
  await mockAuthState(page, ['system:user:query'])
  await mockBoardRoutes(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: '获客看板' })).toHaveCount(0)
})

test('无权用户直链获客看板呈现 404 页面', async ({ page }) => {
  await mockAuthState(page, ['system:user:query'])
  await mockBoardRoutes(page)
  await page.goto('/growth/board')
  // 守卫无权直链跳 NotFound 兜底路由（URL 经 pathMatch 保持原路径，页面呈现 404 文案）
  await expect(page.getByText('页面不存在或已被移除')).toBeVisible()
  await expect(page.getByText('404', { exact: true })).toBeVisible()
})
