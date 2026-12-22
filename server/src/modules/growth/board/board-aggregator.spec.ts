import { describe, expect, it } from '@jest/globals'

import {
  accumulateAwardRows,
  accumulateProcessRows,
  buildAwardStatRows,
  buildProcessStatRows,
  cleanAmount,
  createAwardAggregator,
  createProcessAggregator,
  deriveCategory,
  isPlaceholderSupplier,
  lastCompleteMonths,
  monthKeyFromEpoch,
  normalizePartyKey,
} from './board-aggregator'
import type { BoardStatWindow } from './board-aggregator'
import type { DatahubAwardVo, DatahubProcessVo } from '../../datahub-client/datahub-client.types'

const WINDOW: BoardStatWindow = {
  windowStart: '2025-12-01',
  windowEnd: '2026-12-20',
  computedAt: new Date('2026-12-20T08:00:00Z'),
  snapshotVersion: 'sv-test-1',
}

function makeProcessRow(overrides: Partial<DatahubProcessVo> = {}): DatahubProcessVo {
  return {
    id: 'p1',
    ocid: 'ocds-0001',
    title: '测试公告',
    buyerName: 'Buyer A',
    stage: 'tender',
    processDate: Date.UTC(2026, 5, 15),
    budgetAmount: 12345.67,
    budgetCurrency: 'GBP',
    mainScheme: 'CPV',
    mainCode: '33190000',
    sourceUrl: null,
    lineNo: 1,
    ...overrides,
  }
}

function makeAward(overrides: Partial<DatahubAwardVo> = {}): DatahubAwardVo {
  return {
    id: 'a1',
    awardId: 'aw-1',
    title: '测试授标',
    status: 'complete',
    awardDate: Date.UTC(2026, 5, 15),
    amount: 20000,
    currency: 'EUR',
    supplierNames: ['Acme GmbH'],
    processId: 'p1',
    ocid: 'ocds-0001',
    ...overrides,
  }
}

describe('获客看板聚合器（§4.6 口径守护）', () => {
  it('金额清洗四分支：≥1e10 截尾 / 零负剔除 / 微值计数 / 正常入桶 cents 精度', () => {
    const agg = createProcessAggregator('ocp-de-bmi', 'DE', '德国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: 'a', budgetAmount: 2e10, mainCode: null }),
      makeProcessRow({ id: 'b', budgetAmount: -500, mainCode: null }),
      makeProcessRow({ id: 'c', budgetAmount: 0, mainCode: null }),
      makeProcessRow({ id: 'd', budgetAmount: 500, mainCode: null }),
      makeProcessRow({ id: 'e', budgetAmount: 12345.67 }),
    ])

    const cell = agg.month.get('2026-06')
    expect(cell).toBeDefined()
    expect(cell!.processCount).toBe(5)
    expect(cell!.amountTrimmed).toBe(1)
    expect(cell!.amountZeroNeg).toBe(2)
    expect(cell!.amountMicro).toBe(1)
    expect(cell!.amountMissing).toBe(0)
    // cents 精度：12345.67 → 1234567 整数分累加，杜绝浮点误差
    expect(cell!.amounts.get('GBP')).toEqual({ cents: 1234567, count: 1 })
    expect(agg.meta.trimmedRows).toBe(1)
    expect(agg.meta.zeroNegRows).toBe(2)
    expect(agg.meta.microRows).toBe(1)
    expect(agg.meta.amountMissingRows).toBe(0)
  })

  it('金额缺失与币种缺失按缺失档计数，绝不跨币种累加', () => {
    expect(cleanAmount(null, 'GBP')).toEqual({ kind: 'missing' })
    expect(cleanAmount(5000, null)).toEqual({ kind: 'missing' })
    // 源缺省币种兜底：金额有值但币种缺失时按源标注
    expect(cleanAmount(5000, null, 'GBP')).toEqual({ kind: 'bucketed', currency: 'GBP', cents: 500000 })
    // 非法币种形态（非 ISO 4217 三大写字母）不可归属，按缺失处理（防 CHECK 违约）
    expect(cleanAmount(5000, 'gb', 'GBP')).toEqual({ kind: 'missing' })
  })

  it('币种不合并（防误读契约守护）：同月 GBP 与 EUR 两桶分离，落库两行且无跨币种合计行', () => {
    const agg = createProcessAggregator('ocp-gb-fts', 'GB', '英国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: 'g', budgetAmount: 1200, budgetCurrency: 'GBP' }),
      makeProcessRow({ id: 'e', budgetAmount: 2300, budgetCurrency: 'EUR' }),
    ])

    const cell = agg.month.get('2026-06')!
    expect([...cell.amounts.keys()].sort()).toEqual(['EUR', 'GBP'])

    const rows = buildProcessStatRows(agg, WINDOW)
    const amountRows = rows.filter(row => row.dimType === 'month' && row.currency !== '')
    expect(amountRows).toHaveLength(2)
    expect(amountRows.map(row => row.currency).sort()).toEqual(['EUR', 'GBP'])
    expect(amountRows.find(row => row.currency === 'EUR')).toMatchObject({ amountTotal: '2300.00', processCount: 1 })
    expect(amountRows.find(row => row.currency === 'GBP')).toMatchObject({ amountTotal: '1200.00', processCount: 1 })
    // 不存在任何承载两币种和值的行
    expect(amountRows.every(row => ['EUR', 'GBP'].includes(row.currency))).toBe(true)
  })

  it('品类前缀分组：CPV/NAICS 同数字不合并，畸形短码与无码归 NONE 桶', () => {
    const cpv = deriveCategory('CPV', '33190000')
    const naics = deriveCategory('NAICS', '339999')
    expect(cpv).toMatchObject({ scheme: 'CPV', dimKey: 'CPV:33', sampleCode: '33190000' })
    expect(naics).toMatchObject({ scheme: 'NAICS', dimKey: 'NAICS:33', sampleCode: '339999' })
    // 禁止跨 scheme 同数字合并：键携带 scheme 前缀
    expect(cpv.dimKey).not.toBe(naics.dimKey)
    // 长度 <2 的畸形值整码归 NONE 桶
    expect(deriveCategory('CPV', '7').dimKey).toBe('NONE:RAW')
    expect(deriveCategory('CPV', null).dimKey).toBe('NONE:RAW')
    expect(deriveCategory(null, '33190000').dimKey).toBe('NONE:RAW')
    // 其他体系保持 scheme 前缀未分组桶
    expect(deriveCategory('XYZ', '33190000')).toMatchObject({ scheme: 'XYZ', dimKey: 'XYZ:RAW' })

    // 聚合落格：同 division 聚成单桶且保留完整原码样本（前 5 个去重）
    const agg = createProcessAggregator('ocp-gb-fts', 'GB', '英国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: '1', mainCode: '33190000' }),
      makeProcessRow({ id: '2', mainCode: '33200000' }),
      makeProcessRow({ id: '3', mainCode: '33190000' }),
      makeProcessRow({ id: '4', mainCode: '33111111' }),
      makeProcessRow({ id: '5', mainCode: '33122222' }),
      makeProcessRow({ id: '6', mainCode: '33133333' }),
      makeProcessRow({ id: '7', mainCode: '33144444' }),
    ])
    const group = agg.category.get('CPV:33')!
    expect(group.scheme).toBe('CPV')
    expect(group.samples).toHaveLength(5)
    expect(group.samples).not.toContain('33144444') // 只保留前 5 个
  })

  it('占位供应商过滤：natural person / --- / 空名 / 纯符号不入聚合且精确累加，正常名照常', () => {
    expect(isPlaceholderSupplier('natural person')).toBe(true)
    expect(isPlaceholderSupplier('NATURAL PERSON')).toBe(true)
    expect(isPlaceholderSupplier(' Natural Person ')).toBe(true)
    expect(isPlaceholderSupplier('---')).toBe(true)
    expect(isPlaceholderSupplier('')).toBe(true)
    expect(isPlaceholderSupplier('   ')).toBe(true)
    expect(isPlaceholderSupplier('***')).toBe(true)
    expect(isPlaceholderSupplier('Acme GmbH')).toBe(false)

    const agg = createAwardAggregator()
    accumulateAwardRows(agg, [
      makeAward({ supplierNames: ['natural person'] }),
      makeAward({ supplierNames: ['NATURAL PERSON'] }),
      makeAward({ supplierNames: ['---'] }),
      makeAward({ supplierNames: [''] }),
      makeAward({ supplierNames: ['   '] }),
      makeAward({ supplierNames: ['Acme GmbH'] }),
    ])
    expect(agg.meta.placeholderSuppliers).toBe(5)
    expect([...agg.supplier.keys()]).toEqual(['acme gmbh'])
    expect(agg.supplier.get('acme gmbh')!.awardCount).toBe(1)
  })

  it('授标 supplierNames 逐名展开：一名多 award 累加，单 award 内归一化名去重', () => {
    const agg = createAwardAggregator()
    accumulateAwardRows(agg, [
      makeAward({ supplierNames: ['Acme GmbH', 'ACME   GmbH'] }),
      makeAward({ supplierNames: ['acme gmbh'] }),
    ])
    const supplier = agg.supplier.get('acme gmbh')!
    expect(supplier).toBeDefined()
    expect(supplier.awardCount).toBe(2) // 单 award 内重复合并，跨 award 累加
  })

  it('归月与缺失：epoch 转 UTC 月键，null 日期只计 dateMissingRows 不进任何维度', () => {
    expect(monthKeyFromEpoch(Date.UTC(2026, 5, 15, 23, 59))).toBe('2026-06')

    const agg = createProcessAggregator('ocp-gb-fts', 'GB', '英国')
    accumulateProcessRows(agg, [
      makeProcessRow({ processDate: null, budgetAmount: 5000 }),
      makeProcessRow({ id: 'ok' }),
    ])
    expect(agg.meta.dateMissingRows).toBe(1)
    expect(agg.month.size).toBe(1)
    expect(agg.month.get('2026-06')!.processCount).toBe(1)
    expect(agg.buyer.size).toBe(1) // 缺日期行不进买方维度
  })

  it('买方归一化与缺失：多空白折叠 lowercase 截 300，空名与纯符号计 buyerMissing', () => {
    expect(normalizePartyKey('  Multi   Space  Co ')).toBe('multi space co')
    expect(normalizePartyKey('---')).toBeNull()
    expect(normalizePartyKey('   ')).toBeNull()
    expect(normalizePartyKey('A'.repeat(400))).toHaveLength(300)

    const agg = createProcessAggregator('ocp-gb-fts', 'GB', '英国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: '1', buyerName: 'Health  Board' }),
      makeProcessRow({ id: '2', buyerName: 'health board' }),
      makeProcessRow({ id: '3', buyerName: '---' }),
      makeProcessRow({ id: '4', buyerName: null }),
    ])
    expect(agg.meta.buyerMissing).toBe(2)
    const buyer = agg.buyer.get('health board')!
    expect(buyer.name).toBe('Health  Board') // 原名留展示列（仅 trim）
    expect(buyer.total.processCount).toBe(2) // 同名不同写按归一化键聚合（未归并口径的显式保留）
  })

  it('哨兵行制与近 3 完整月：buyer / supplier 行 statMonth=ALL，recent3m 锚定窗口末日完整月', () => {
    const agg = createProcessAggregator('ocp-gb-fts', 'GB', '英国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: '1', buyerName: 'Buyer A', processDate: Date.UTC(2026, 8, 10) }), // 2026-09（近3）
      makeProcessRow({ id: '2', buyerName: 'Buyer A', processDate: Date.UTC(2026, 9, 10) }), // 2026-10（近3）
      makeProcessRow({ id: '3', buyerName: 'Buyer A', processDate: Date.UTC(2026, 10, 10) }), // 2026-11（近3外，完整月外锚点内）
      makeProcessRow({ id: '4', buyerName: 'Buyer A', processDate: Date.UTC(2026, 4, 10) }), // 2026-05（远月）
    ])
    const rows = buildProcessStatRows(agg, WINDOW)
    const buyerRow = rows.find(row => row.dimType === 'buyer')!
    expect(buyerRow.statMonth).toBe('ALL')
    expect(buyerRow.lastActivityMonth).toBe('2026-11')
    // 窗口末日 2026-12-20 当月不完整：近 3 完整月 = 2026-09 / 10 / 11
    expect(buyerRow.recent3mCount).toBe(3)
    expect(lastCompleteMonths('2026-12-20', 3)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(lastCompleteMonths('2026-12-31', 3)).toEqual(['2026-10', '2026-11', '2026-12'])
  })

  it('授标环行制：award_month 行 sourceCode=ALL，供应商行窗口合计', () => {
    const agg = createAwardAggregator()
    accumulateAwardRows(agg, [
      makeAward({ awardDate: Date.UTC(2026, 5, 2) }),
      makeAward({ awardDate: Date.UTC(2026, 5, 20), supplierNames: ['Beta Ltd'] }),
    ])
    const rows = buildAwardStatRows(agg, WINDOW)
    const monthRow = rows.find(row => row.dimType === 'award_month' && row.currency === '')!
    expect(monthRow.sourceCode).toBe('ALL')
    expect(monthRow.awardCount).toBe(2)
    const supplierRows = rows.filter(row => row.dimType === 'supplier')
    expect(supplierRows.map(row => row.statMonth)).toEqual(['ALL', 'ALL'])
    expect(supplierRows.find(row => row.dimKey === 'beta ltd')!.awardCount).toBe(1)
  })

  it('核心获客池口径：有分类码且原始金额为正才计入（与审计 44,196 的「正金额」对齐，含微值与截尾正额）', () => {
    const agg = createProcessAggregator('ocp-de-bmi', 'DE', '德国')
    accumulateProcessRows(agg, [
      makeProcessRow({ id: 'ok', budgetAmount: 5000 }), // 正常桶
      makeProcessRow({ id: 'micro', budgetAmount: 500 }), // 微值正额
      makeProcessRow({ id: 'noCode', budgetAmount: 5000, mainCode: null }), // 无分类码
      makeProcessRow({ id: 'neg', budgetAmount: -5 }), // 零负
      makeProcessRow({ id: 'miss', budgetAmount: null }), // 缺失
    ])
    const cell = agg.month.get('2026-06')!
    expect(cell.processCount).toBe(5)
    expect(cell.qualifyingCount).toBe(2)
  })
})

it('小类按完整主码归一，按月分币种，缺码与其他分类体系不分摊', () => {
  const agg = createProcessAggregator('ocp-gb-cf', 'GB', '英国')
  accumulateProcessRows(agg, [
    makeProcessRow({ mainCode: '35111300-8' }),
    makeProcessRow({ mainCode: '35111300', budgetAmount: null, processDate: Date.UTC(2026, 5, 18) }),
    makeProcessRow({ mainCode: '35111320', budgetCurrency: 'EUR' }),
    makeProcessRow({ mainCode: '35' }),
    makeProcessRow({ mainCode: '351113', mainScheme: 'NAICS' }),
    makeProcessRow({ mainCode: null }),
  ])
  expect(agg.cpv.size).toBe(3)
  const cell = agg.cpv.get('35111300')?.get('2026-06')
  expect(cell).toMatchObject({ processCount: 2, qualifyingCount: 1, amountMissing: 1, latest: '2026-06-18' })
  expect(cell?.amounts.get('GBP')?.cents).toBe(1234567)
  expect(agg.cpv.get('35111320')?.get('2026-06')?.amounts.get('EUR')?.cents).toBe(1234567)
  expect(agg.cpv.get('35000000')?.get('2026-06')?.processCount).toBe(1)
})
