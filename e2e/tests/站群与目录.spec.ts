// 纯前端链路用例：站群与目录业务页面——商品中心 PimProduct（SPU 列表 / SKU 版本历史抽屉 / 改码弹窗）
// 与 PimImport（导入向导步骤切换）、站群总览 CmsSite（列表筛选 / 批量建站弹窗 / 发布联检弹窗）、
// 增长运营 GrowthAiDraft（AI 失败态草稿降级提示与人工编辑保存）。认证态与业务接口均由 route mock 接管
import { Buffer } from 'node:buffer'

import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { mockAuthState } from './support/auth'
import { clickRowAction } from './support/row-actions'

const ALL_BIZ_PERMISSIONS = [
  'pim:product:query',
  'pim:product:create',
  'pim:product:update',
  'pim:product:delete',
  'pim:sku:query',
  'pim:sku:create',
  'pim:sku:update',
  'pim:import:query',
  'pim:import:execute',
  'pim:media:retry',
  'cms:site:query',
  'cms:site:create',
  'cms:site:update',
  'cms:site:publish',
  'cms:site:preview',
  'cms:domain:manage',
  'growth:ai:query',
  'growth:ai:edit',
  'growth:ai:generate',
  'growth:ai:apply',
]

async function clickTableRowAction(
  tableRoot: Locator,
  rowText: string,
  actionName: string,
): Promise<void> {
  const page = tableRoot.page()
  const mainRow = tableRoot
    .locator('.vxe-table--main-wrapper .vxe-body--row')
    .filter({ hasText: rowText })
    .first()
  await expect(mainRow).toBeVisible()
  const rowid = await mainRow.getAttribute('rowid')
  const fixedRow = rowid
    ? tableRoot.locator(`.vxe-table--fixed-right-wrapper .vxe-body--row[rowid="${rowid}"]`)
    : mainRow
  const targetRow = (await fixedRow.isVisible().catch(() => false)) ? fixedRow : mainRow
  await clickRowAction(page, targetRow, actionName)
}

async function setupPimRoutes(
  page: Page,
  callbacks: {
    onRenameSku?: (skuId: string, body: { newSkuCode: string; reason?: string }) => void
  } = {},
): Promise<void> {
  const now = Date.UTC(2026, 11, 11, 8, 0, 0)
  const skuItem = {
    id: 'sku-1',
    productId: 'prod-1',
    spuCode: 'SPU-BOLT-001',
    skuCode: 'BOLT-M8-SS304',
    nameI18n: { 'zh-CN': 'M8x30 304不锈钢螺栓', en: 'M8x30 SS304 Hex Bolt' },
    unit: 'PCS',
    moq: 1000,
    referencePrice: '0.18',
    currency: 'USD',
    hsCode: '73181500',
    specs: { material: 'SS304', thread: 'M8' },
    images: ['https://cdn.example.com/bolt-m8.jpg'],
    currentVersionId: 'ver-2',
    currentVersionNo: 2,
    status: 1,
    createTime: now - 3600_000,
  }

  const version2 = {
    id: 'ver-2',
    skuId: 'sku-1',
    versionNo: 2,
    skuCodeSnapshot: 'BOLT-M8-SS304',
    nameI18nSnapshot: { 'zh-CN': 'M8x30 304不锈钢螺栓', en: 'M8x30 SS304 Hex Bolt' },
    unitSnapshot: 'PCS',
    moqSnapshot: 1000,
    referencePriceSnapshot: '0.18',
    currencySnapshot: 'USD',
    hsCodeSnapshot: '73181500',
    specSnapshot: { material: 'SS304', thread: 'M8' },
    imagesSnapshot: ['https://cdn.example.com/bolt-m8.jpg'],
    contentHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    changeNote: '调整阶梯起订量与参考单价',
    createTime: now - 1800_000,
  }

  const version1 = {
    id: 'ver-1',
    skuId: 'sku-1',
    versionNo: 1,
    skuCodeSnapshot: 'BOLT-M8-OLD',
    nameI18nSnapshot: { 'zh-CN': 'M8 304螺栓(初版)', en: 'M8 SS304 Hex Bolt v1' },
    unitSnapshot: 'PCS',
    moqSnapshot: 500,
    referencePriceSnapshot: '0.20',
    currencySnapshot: 'USD',
    hsCodeSnapshot: '73181500',
    specSnapshot: { material: 'SS304' },
    imagesSnapshot: [],
    contentHash: '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4',
    changeNote: '初始建档快照',
    createTime: now - 7200_000,
  }

  await page.route(url => url.pathname.startsWith('/api/pim/'), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method().toUpperCase()

    if (url.pathname === '/api/pim/categories/tree' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: [
            {
              id: 'cat-1',
              parentId: null,
              code: 'fasteners',
              nameI18n: { 'zh-CN': '工业紧固件', en: 'Fasteners' },
              sort: 1,
              status: 1,
              children: [],
              createTime: now,
            },
          ],
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/products' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            list: [
              {
                id: 'prod-1',
                spuCode: 'SPU-BOLT-001',
                categoryId: 'cat-1',
                categoryName: '工业紧固件',
                nameI18n: { 'zh-CN': '不锈钢六角螺栓', en: 'SS304 Hex Bolt' },
                summaryI18n: {},
                descriptionI18n: {},
                brandName: 'ApexFast',
                coverImageKey: null,
                status: 1,
                skuCount: 1,
                createTime: now,
              },
              {
                id: 'prod-2',
                spuCode: 'SPU-NUT-002',
                categoryId: 'cat-1',
                categoryName: '工业紧固件',
                nameI18n: { 'zh-CN': '法兰防松螺母', en: 'Flange Lock Nut' },
                summaryI18n: {},
                descriptionI18n: {},
                brandName: 'ApexFast',
                coverImageKey: null,
                status: 0,
                skuCount: 2,
                createTime: now - 1000,
              },
            ],
            total: 2,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/products/prod-1' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            id: 'prod-1',
            spuCode: 'SPU-BOLT-001',
            categoryId: 'cat-1',
            categoryName: '工业紧固件',
            nameI18n: { 'zh-CN': '不锈钢六角螺栓', en: 'SS304 Hex Bolt' },
            summaryI18n: {},
            descriptionI18n: {},
            brandName: 'ApexFast',
            coverImageKey: null,
            status: 1,
            skus: [skuItem],
            createTime: now,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/skus/sku-1/versions' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: [version2, version1] }),
      })
      return
    }

    if (url.pathname === '/api/pim/skus/versions/ver-1' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: version1 }),
      })
      return
    }

    if (url.pathname === '/api/pim/skus/sku-1/rename-code' && method === 'POST') {
      const body = req.postDataJSON() as { newSkuCode: string; reason?: string }
      callbacks.onRenameSku?.('sku-1', body)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: null }),
      })
      return
    }

    if (url.pathname === '/api/pim/media-tasks' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: { list: [], total: 0 } }),
      })
      return
    }

    if (url.pathname === '/api/pim/imports/parse-headers' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            fileKey: 'imports/supplier-catalog.csv',
            fileName: 'supplier-catalog.csv',
            headers: ['sku_code', 'name_en', 'unit', 'reference_price'],
            sampleRows: [
              {
                sku_code: 'BOLT-M10-SS316',
                name_en: 'SS316 Hex Bolt M10',
                unit: 'PCS',
                reference_price: '0.32',
              },
            ],
            totalRows: 2,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/imports/precheck' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            id: 'batch-1',
            sourceFileName: 'supplier-catalog.csv',
            sourceFileKey: 'imports/supplier-catalog.csv',
            columnMapping: { skuCode: 'sku_code', nameEn: 'name_en', unit: 'unit' },
            status: 1, // PRECHECKED
            totalRows: 2,
            createCount: 1,
            updateCount: 0,
            skipCount: 0,
            errorCount: 1,
            executedAt: null,
            createTime: now,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/imports/batch-1/rows' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            list: [
              {
                id: 'row-1',
                batchId: 'batch-1',
                rowNo: 2,
                skuCode: 'BOLT-M10-SS316',
                matchedSkuId: null,
                matchedByAlias: false,
                action: 1, // CREATE
                rawData: {},
                normalizedData: {},
                errorMessages: [],
                resultStatus: 0,
              },
              {
                id: 'row-2',
                batchId: 'batch-1',
                rowNo: 3,
                skuCode: null,
                matchedSkuId: null,
                matchedByAlias: false,
                action: 4, // ERROR
                rawData: {},
                normalizedData: null,
                errorMessages: ['缺少必填 SKU 编码'],
                resultStatus: 0,
              },
            ],
            total: 2,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/pim/imports/batch-1/commit' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            batchId: 'batch-1',
            status: 4, // PARTIAL
            createdCount: 1,
            updatedCount: 0,
            skippedCount: 1,
            mediaTaskCount: 2,
          },
        }),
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

async function setupCmsRoutes(page: Page): Promise<void> {
  const now = Date.UTC(2026, 11, 11, 8, 0, 0)
  const sites = [
    {
      id: 'site-us',
      code: 'brand-us',
      name: '北美工业站',
      templateId: 'tpl-1',
      syncedTemplateVersion: 2,
      defaultCollectionId: 'col-1',
      locales: ['en'],
      defaultLocale: 'en',
      themeConfig: {},
      contactConfig: {},
      navigationI18n: {},
      seoDefaultsI18n: {},
      publishedReleaseId: 'rel-1',
      publishedAt: now - 86_400_000,
      status: 1, // ACTIVE
      primaryDomain: {
        id: 'dom-us',
        siteId: 'site-us',
        host: 'www.brand-us.example',
        isPrimary: true,
        dnsStatus: 1,
        tlsStatus: 1,
        tlsExpiresAt: now + 60 * 86_400_000,
        lastCheckedAt: now,
        lastCheckError: null,
        createTime: now,
      },
      hasAlert: false,
      createTime: now,
    },
    {
      id: 'site-eu',
      code: 'brand-eu',
      name: '欧洲测试站',
      templateId: 'tpl-1',
      syncedTemplateVersion: 2,
      defaultCollectionId: 'col-1',
      locales: ['en', 'zh-CN'],
      defaultLocale: 'en',
      themeConfig: {},
      contactConfig: {},
      navigationI18n: {},
      seoDefaultsI18n: {},
      publishedReleaseId: null,
      publishedAt: null,
      status: 0, // DRAFT
      primaryDomain: {
        id: 'dom-eu',
        siteId: 'site-eu',
        host: 'eu.brand-test.example',
        isPrimary: true,
        dnsStatus: 2, // ERROR
        tlsStatus: 0, // UNISSUED
        tlsExpiresAt: null,
        lastCheckedAt: now,
        lastCheckError: 'CNAME record not found',
        createTime: now,
      },
      hasAlert: true,
      createTime: now - 3600_000,
    },
  ]

  await page.route(url => url.pathname.startsWith('/api/cms/'), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method().toUpperCase()

    if (url.pathname === '/api/cms/templates' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: [
            {
              id: 'tpl-1',
              code: 'industrial-pro',
              name: '工业品标准模板',
              description: null,
              templateVersion: 2,
              themeTokens: {},
              defaultPagesSchema: [],
              status: 1,
              createTime: now,
            },
          ],
        }),
      })
      return
    }

    if (url.pathname === '/api/cms/collections' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: [
            {
              id: 'col-1',
              code: 'featured',
              name: '主推紧固件集合',
              selectionMode: 1,
              productIds: ['prod-1'],
              filterRule: {},
              status: 1,
              createTime: now,
            },
          ],
        }),
      })
      return
    }

    if (url.pathname === '/api/cms/sites/overview' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            totalSites: 2,
            activeSites: 1,
            draftSites: 1,
            disabledSites: 0,
            domainErrorCount: 1,
            tlsExpiringCount: 0,
          },
        }),
      })
      return
    }

    if (url.pathname === '/api/cms/sites' && method === 'GET') {
      const keyword = (url.searchParams.get('keyword') ?? '').trim().toLowerCase()
      const hasAlert = url.searchParams.get('hasAlert')
      const status = url.searchParams.get('status')
      const filtered = sites.filter((item) => {
        if (keyword) {
          const text = `${item.code} ${item.name} ${item.primaryDomain?.host ?? ''}`.toLowerCase()
          if (!text.includes(keyword)) {
            return false
          }
        }
        if (hasAlert === 'true' && !item.hasAlert) {
          return false
        }
        if (status !== null && status !== '' && String(item.status) !== status) {
          return false
        }
        return true
      })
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

    if (url.pathname === '/api/cms/sites/site-eu/publish/precheck' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: {
            passed: false,
            blockingCount: 1,
            warningCount: 1,
            items: [
              {
                key: 'domain-dns',
                label: '主域名 DNS 与 TLS 就绪',
                passed: false,
                severity: 'error',
                message: '主域名 eu.brand-test.example 尚未完成 DNS 解析验证',
              },
              {
                key: 'mail-routing',
                label: '询盘邮箱路由校验',
                passed: false,
                severity: 'warning',
                message: '当前站点未绑定专属外贸收件箱，将回落默认队列',
              },
            ],
          },
        }),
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

async function setupGrowthRoutes(
  page: Page,
  callbacks: {
    onSaveDraft?: (id: string, finalContent: Record<string, unknown>) => void
  } = {},
): Promise<void> {
  const now = Date.UTC(2026, 11, 11, 8, 0, 0)
  let draftRecord = {
    id: 'draft-fail-1',
    siteId: 'site-us',
    siteName: '北美工业站',
    productId: 'prod-1',
    productName: '不锈钢六角螺栓',
    skuVersionId: 'ver-2',
    providerId: 'prov-1',
    locale: 'en',
    draftType: 1, // PRODUCT_DETAIL
    sourceType: 1, // AI
    promptInputs: { keywords: 'SS304 Hex Bolt' },
    aiOutput: null,
    finalContent: null as Record<string, unknown> | null,
    status: 2, // FAILED
    lastError: 'OpenAI upstream timeout (504)',
    appliedTarget: null,
    appliedAt: null,
    createTime: now,
  }

  await page.route(url => url.pathname.startsWith('/api/growth/'), async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method().toUpperCase()

    if (url.pathname === '/api/growth/ai-providers' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: [] }),
      })
      return
    }

    if (url.pathname === '/api/growth/ai-drafts' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          data: { list: [draftRecord], total: 1 },
        }),
      })
      return
    }

    if (url.pathname === '/api/growth/ai-drafts/draft-fail-1' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, data: draftRecord }),
      })
      return
    }

    if (url.pathname === '/api/growth/ai-drafts/draft-fail-1' && method === 'PUT') {
      const body = req.postDataJSON() as { finalContent: Record<string, unknown> }
      callbacks.onSaveDraft?.('draft-fail-1', body.finalContent)
      draftRecord = {
        ...draftRecord,
        finalContent: body.finalContent,
        status: 3, // EDITED
        sourceType: 3, // MANUAL_FALLBACK
      }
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

test.describe('站群与目录', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuthState(page, ALL_BIZ_PERMISSIONS)
  })

  test('商品中心 PimProduct：产品列表、SKU 版本历史抽屉与改码弹窗', async ({ page }) => {
    const renameCalls: { skuId: string; newSkuCode: string; reason?: string }[] = []
    await setupPimRoutes(page, {
      onRenameSku: (skuId, body) => renameCalls.push({ skuId, ...body }),
    })

    await page.goto('/pim/product')

    // 产品主档列表渲染
    const productTable = page.locator('.table-card .vxe-table')
    await expect(productTable.locator('.vxe-body--row').filter({ hasText: 'SPU-BOLT-001' })).toContainText('不锈钢六角螺栓')
    await expect(productTable.locator('.vxe-body--row').filter({ hasText: 'SPU-NUT-002' })).toContainText('法兰防松螺母')

    // 打开 SPU 详情抽屉，查看下属 SKU
    await clickTableRowAction(productTable, 'SPU-BOLT-001', 'SKU 与详情')
    const detailDrawer = page.locator('.el-drawer').filter({ hasText: '产品详情 — SPU-BOLT-001' })
    await expect(detailDrawer).toBeVisible()
    const detailTable = detailDrawer.locator('.vxe-table')
    await expect(detailTable.locator('.vxe-body--row').filter({ hasText: 'BOLT-M8-SS304' })).toBeVisible()

    // 打开 SKU 版本历史抽屉并切换快照
    await clickTableRowAction(detailTable, 'BOLT-M8-SS304', '版本历史')
    const versionDrawer = page.locator('.el-drawer').filter({ hasText: 'SKU 版本历史 — BOLT-M8-SS304' })
    await expect(versionDrawer).toBeVisible()
    await expect(versionDrawer).toContainText('不可变快照（Append-Only）')
    await expect(versionDrawer).toContainText('版本快照详情：v2（BOLT-M8-SS304）')
    await clickTableRowAction(versionDrawer.locator('.vxe-table'), 'BOLT-M8-OLD', '查看快照')
    await expect(versionDrawer).toContainText('版本快照详情：v1（BOLT-M8-OLD）')
    await versionDrawer.locator('.el-drawer__close-btn').click()
    await expect(versionDrawer).toBeHidden()

    // 打开 SKU 改码弹窗并提交
    await clickTableRowAction(detailTable, 'BOLT-M8-SS304', '改码')
    const renameDialog = page.locator('.el-dialog').filter({ hasText: 'SKU 改码（历史别名自动留存）' })
    await expect(renameDialog).toBeVisible()
    await expect(renameDialog).toContainText('改码契约说明')
    await renameDialog.getByPlaceholder('输入新的唯一 SKU 编码').fill('BOLT-M8-304-NEW')
    await renameDialog.getByPlaceholder('如：统一编码规范 / 供应商切换').fill('统一编码规范')
    await renameDialog.getByRole('button', { name: '确认改码' }).click()
    await expect(page.locator('.el-message').getByText('SKU 改码成功，旧编码已沉淀为历史别名')).toBeVisible()
    expect(renameCalls).toEqual([
      { skuId: 'sku-1', newSkuCode: 'BOLT-M8-304-NEW', reason: '统一编码规范' },
    ])
  })

  test('商品中心 PimImport：导入向导四步切换与返回映射', async ({ page }) => {
    await setupPimRoutes(page)
    await page.goto('/pim/import')

    // Step 0：上传样表解析表头
    await expect(page.getByText('拖拽 CSV / XLSX 文件到此处，或点击选择文件')).toBeVisible()
    await page.locator('.el-upload input[type="file"]').setInputFiles({
      name: 'supplier-catalog.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('sku_code,name_en,unit,reference_price\nBOLT-M10-SS316,SS316 Hex Bolt M10,PCS,0.32\n'),
    })

    // Step 1：列映射与样本预览
    await expect(page.locator('.wizard-toolbar')).toContainText('supplier-catalog.csv')
    await expect(page.locator('.wizard-toolbar')).toContainText('共识别 4 列')
    await expect(page.locator('.sample-preview')).toContainText('BOLT-M10-SS316')

    // Step 1 -> Step 2：执行预检并展示预检结果
    await page.getByRole('button', { name: '执行预检' }).click()
    await expect(page.getByText('预计新增 (CREATE)')).toBeVisible()
    await expect(page.locator('.vxe-body--row').filter({ hasText: '缺少必填 SKU 编码' })).toContainText('异常 ERROR')
    const commitBtn = page.getByRole('button', { name: '确认执行导入' })
    await expect(commitBtn).toBeDisabled()

    // Step 2 -> Step 1：返回改映射，再回到 Step 2
    await page.getByRole('button', { name: '返回改映射' }).click()
    await expect(page.getByRole('button', { name: '执行预检' })).toBeVisible()
    await page.getByRole('button', { name: '执行预检' }).click()
    await expect(page.getByText('跳过错误行执行')).toBeVisible()

    // Step 2 -> Step 3：勾选跳过错误行并确认执行导入
    await page.getByText('跳过错误行执行').click()
    await expect(commitBtn).toBeEnabled()
    await commitBtn.click()
    await expect(page.getByText('批量导入执行完成')).toBeVisible()
    await expect(page.getByText('新增：1 条')).toBeVisible()
    await expect(page.getByText('图片转存任务入队：2 条')).toBeVisible()
  })

  test('站群总览 CmsSite：列表筛选、批量建站弹窗与发布联检弹窗', async ({ page }) => {
    await setupCmsRoutes(page)
    await page.goto('/cms/site')

    // 概览统计卡与站点列表渲染
    await expect(page.locator('.status-grid')).toContainText('站点总数')
    const table = page.locator('.table-card .vxe-table')
    await expect(table.locator('.vxe-body--row').filter({ hasText: '北美工业站' })).toBeVisible()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '欧洲测试站' })).toBeVisible()

    // 关键词筛选 + 重置 + 仅看异常开关筛选
    await page.getByPlaceholder('站点编码 / 名称 / 主域').fill('brand-eu')
    await page.getByRole('button', { name: '查询' }).click()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '欧洲测试站' })).toBeVisible()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '北美工业站' })).toHaveCount(0)

    await page.getByRole('button', { name: '重置' }).click()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '北美工业站' })).toBeVisible()

    await page.locator('.el-form-item').filter({ hasText: '仅看异常' }).locator('.el-switch').click()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '欧洲测试站' })).toBeVisible()
    await expect(table.locator('.vxe-body--row').filter({ hasText: '北美工业站' })).toHaveCount(0)
    await page.locator('.el-form-item').filter({ hasText: '仅看异常' }).locator('.el-switch').click()

    // 打开批量建站弹窗
    await page.getByRole('button', { name: '批量建站' }).click()
    const batchDialog = page.locator('.el-dialog').filter({ hasText: '幂等批量建站' })
    await expect(batchDialog).toBeVisible()
    await expect(batchDialog).toContainText('待建站点清单（1 站）')
    await batchDialog.getByRole('button', { name: '取消' }).click()
    await expect(batchDialog).toBeHidden()

    // 打开发布联检弹窗
    await clickTableRowAction(table, '欧洲测试站', '预检发布')
    const publishDialog = page.locator('.el-dialog').filter({ hasText: '发布前联检与发布 — 欧洲测试站' })
    await expect(publishDialog).toBeVisible()
    await expect(publishDialog).toContainText('存在 1 项阻断问题，请先修复后再发布')
    await expect(publishDialog).toContainText('主域名 DNS 与 TLS 就绪')
    await expect(publishDialog).toContainText('询盘邮箱路由校验')
    await expect(publishDialog.getByRole('button', { name: '冻结快照并发布' })).toBeDisabled()
  })

  test('增长运营 GrowthAiDraft：AI 失败态草稿降级提示与人工编辑保存', async ({ page }) => {
    const savedPayloads: { id: string; finalContent: Record<string, unknown> }[] = []
    await setupCmsRoutes(page)
    await setupGrowthRoutes(page, {
      onSaveDraft: (id, finalContent) => savedPayloads.push({ id, finalContent }),
    })

    await page.goto('/growth/ai-draft')

    const table = page.locator('.table-card .vxe-table')
    await expect(table.locator('.vxe-body--row').filter({ hasText: 'OpenAI upstream timeout (504)' })).toContainText('AI 失败待人工')

    // 打开审校 / 降级编辑抽屉
    await clickTableRowAction(table, 'OpenAI upstream timeout (504)', '审校 / 降级编辑')
    const editorDrawer = page.locator('.el-drawer').filter({ hasText: '文案草稿审校 — en' })
    await expect(editorDrawer).toBeVisible()

    // 失败降级提示横幅
    const fallbackAlert = editorDrawer.locator('.el-alert')
    await expect(fallbackAlert).toContainText('AI 生成失败（已触发人工降级通道）：OpenAI upstream timeout (504)')
    await expect(fallbackAlert).toContainText('您可以直接下方人工编写并保存正文，保存后同样可执行「采纳并应用」')

    // 人工编写并保存
    await editorDrawer.getByPlaceholder('标题').fill('SS304 Hex Bolt DIN 933')
    await editorDrawer.getByPlaceholder('核心卖点摘要').fill('Marine grade corrosion-resistant fastener')
    await editorDrawer.getByPlaceholder('详情正文内容').fill('Precision machined SS304 hex bolt with full traceability.')
    await editorDrawer.getByRole('button', { name: '保存审校 / 人工撰写内容' }).click()

    await expect(page.locator('.el-message').getByText('草稿内容已保存')).toBeVisible()
    await expect(editorDrawer.locator('.meta-bar')).toContainText('人工已编辑')
    await expect(editorDrawer.locator('.meta-bar')).toContainText('纯人工降级撰写')
    expect(savedPayloads).toEqual([
      {
        id: 'draft-fail-1',
        finalContent: {
          title: 'SS304 Hex Bolt DIN 933',
          summary: 'Marine grade corrosion-resistant fastener',
          body: 'Precision machined SS304 hex bolt with full traceability.',
          seoTitle: '',
          seoDescription: '',
          seoKeywords: '',
        },
      },
    ])
  })
})
