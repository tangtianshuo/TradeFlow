import { describe, expect, it } from '@jest/globals'

import {
  buildAttachmentCard,
  extractCardsFromToolResult,
  getToolLabel,
  summarizeToolResult,
} from './ai-card-extractor'

describe('ai-card-extractor（结构化业务卡片提取与步骤摘要）', () => {
  it('getToolLabel 应返回中文友好工具名，未知工具回退原名', () => {
    expect(getToolLabel('inspect_sites_ops')).toBe('巡检独立站群状态')
    expect(getToolLabel('precheck_and_preview_site')).toBe('执行发布联检与生成预览')
    expect(getToolLabel('custom_unknown_tool')).toBe('custom_unknown_tool')
  })

  it('buildAttachmentCard 应生成 file_parse 卡片并保留表格预览结构', () => {
    const card = buildAttachmentCard({
      id: 'att-1',
      fileName: 'flask-specs.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 4096,
      kind: 'spreadsheet',
      summary: '1 个工作表 · 3 列 · 12 行数据',
      sheetNames: ['Sheet1'],
      columns: ['SPU', 'Capacity', 'Material'],
      rowCount: 12,
      previewRows: [{ SPU: 'SPU-1', Capacity: '500mL', Material: '316SS' }],
    })

    expect(card).toMatchObject({
      kind: 'file_parse',
      attachmentId: 'att-1',
      fileKind: 'spreadsheet',
      fileName: 'flask-specs.xlsx',
      rowCount: 12,
    })
  })

  it('inspect_sites_ops 输出应提取为 site_ops 卡片并生成简洁摘要', () => {
    const output = {
      summary: { totalSites: 2, activeSites: 2, abnormalSites: 0 },
      sites: [
        { id: 's1', code: 'poenyhome', name: 'Poenyhome', primaryHost: 'www.poenyhome.com', isAbnormal: false },
        { id: 's2', code: 'safetybackpack', name: 'SafetyBackpack', primaryHost: 'www.safetybackpack.com', isAbnormal: false },
      ],
    }
    const cards = extractCardsFromToolResult('inspect_sites_ops', output)
    expect(cards).toEqual([
      {
        kind: 'site_ops',
        summary: output.summary,
        sites: output.sites,
      },
    ])
    expect(summarizeToolResult('inspect_sites_ops', output)).toBe('巡检 2 个站点（0 异常）')
  })

  it('precheck_and_preview_site 输出应提取为 site_preview 卡片', () => {
    const expires = new Date('2026-12-25T15:00:00.000Z')
    const output = {
      site: { id: 's1', code: 'poenyhome', name: 'Poenyhome 保温杯站', primaryHost: 'www.poenyhome.com' },
      passed: true,
      blockingCount: 0,
      warningCount: 1,
      blockingFailures: [],
      warnings: [{ code: 'MAIL_ROUTE_WARN', message: '提示信息' }],
      previewUrl: 'https://www.poenyhome.com/en?preview_token=tok123',
      previewExpiresAt: expires,
    }
    const cards = extractCardsFromToolResult('precheck_and_preview_site', output)
    expect(cards).toEqual([
      {
        kind: 'site_preview',
        siteCode: 'poenyhome',
        siteName: 'Poenyhome 保温杯站',
        primaryHost: 'www.poenyhome.com',
        passed: true,
        blockingCount: 0,
        warningCount: 1,
        warnings: output.warnings,
        blockingFailures: [],
        previewUrl: 'https://www.poenyhome.com/en?preview_token=tok123',
        previewExpiresAt: '2026-12-25T15:00:00.000Z',
      },
    ])
    expect(summarizeToolResult('precheck_and_preview_site', output)).toContain('30 分钟草稿预览链接')
  })

  it('inspect_outbox_tasks 输出应提取为 outbox_health 卡片并截取前 6 条异常任务', () => {
    const recentTasks = Array.from({ length: 8 }, (_, idx) => ({
      id: `task-${idx + 1}`,
      taskType: 'cms.site.publish',
      status: 'FAILED(失败)',
    }))
    const output = {
      statusSummary: { 'SUCCEEDED(已成功)': 42, 'FAILED(失败)': 2 },
      recentTasks,
    }
    const cards = extractCardsFromToolResult('inspect_outbox_tasks', output)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({
      kind: 'outbox_health',
      statusSummary: { 'SUCCEEDED(已成功)': 42, 'FAILED(失败)': 2 },
    })
    if (cards[0]?.kind === 'outbox_health') {
      expect(cards[0].abnormalTasks).toHaveLength(6)
    }
  })

  it('get_product_detail 与 list_site_products 输出应提取为 product_spec 卡片（含前 4 项动态参数与站点路径）', () => {
    const detailOutput = {
      product: {
        id: 'prod-1',
        spuCode: 'SPU-DRINK-500',
        nameI18n: { en: 'Titanium Vacuum Flask', 'zh-CN': '纯钛保温杯' },
        brandName: 'Poenyhome',
        material: 'Titanium',
        status: 1,
        skus: [{ id: 'sku-1' }, { id: 'sku-2' }],
        parameters: [
          { name: { en: 'Capacity', 'zh-CN': '容量' }, value: { en: '500', 'zh-CN': '500' }, unit: 'mL' },
          { name: { en: 'Weight', 'zh-CN': '净重' }, value: { en: '210', 'zh-CN': '210' }, unit: 'g' },
          { name: { en: 'Thermal', 'zh-CN': '保温时长' }, value: { en: '12h >= 68C' } },
          { name: { en: 'Diameter', 'zh-CN': '口径' }, value: { en: '52' }, unit: 'mm' },
          { name: { en: 'Extra', 'zh-CN': '第五项' }, value: { en: 'ignored' } },
        ],
      },
      siteListings: [
        { siteCode: 'poenyhome', siteSlug: '500-titanium-flask', isPublished: true },
      ],
    }

    const detailCards = extractCardsFromToolResult('get_product_detail', detailOutput)
    expect(detailCards).toHaveLength(1)
    expect(detailCards[0]).toEqual({
      kind: 'product_spec',
      products: [
        {
          id: 'prod-1',
          spuCode: 'SPU-DRINK-500',
          nameEn: 'Titanium Vacuum Flask',
          nameZh: '纯钛保温杯',
          brandName: 'Poenyhome',
          material: 'Titanium',
          status: 1,
          skuCount: 2,
          topParameters: [
            { label: 'Capacity / 容量', value: '500 mL' },
            { label: 'Weight / 净重', value: '210 g' },
            { label: 'Thermal / 保温时长', value: '12h >= 68C' },
            { label: 'Diameter / 口径', value: '52 mm' },
          ],
          publishedSites: ['poenyhome (/500-titanium-flask)'],
        },
      ],
    })

    const siteProductsOutput = {
      site: { id: 's1', code: 'poenyhome', name: 'Poenyhome' },
      total: 1,
      items: [
        {
          siteProductId: 'sp-1',
          productId: 'prod-2',
          spuCode: 'SPU-450',
          title: { en: '450mL Tumbler', 'zh-CN': '450mL 随行杯' },
          siteSlug: '450-zdbd-1004',
          isPublished: true,
          enabledSkuCount: 3,
        },
      ],
    }
    const siteCards = extractCardsFromToolResult('list_site_products', siteProductsOutput)
    expect(siteCards[0]).toMatchObject({
      kind: 'product_spec',
      products: [
        {
          id: 'prod-2',
          spuCode: 'SPU-450',
          skuCount: 3,
          publishedSites: ['poenyhome (/450-zdbd-1004)'],
        },
      ],
    })
  })
})
