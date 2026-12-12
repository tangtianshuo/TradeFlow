import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ANALYTICS_DRILLDOWN_METRIC,
  formatAnalyticsPercent,
  formatResponseDuration,
  getAnalyticsDrilldownApi,
  getAnalyticsFinanceApi,
  getAnalyticsFunnelApi,
  getAnalyticsLifecycleApi,
  getAnalyticsOpsHealthApi,
  hasAnalyticsProfitAccess,
  isFinanceProfitAvailable,
  rebuildAnalyticsSnapshotsApi,
} from '@/api/analytics/dashboard'
import { http } from '@/api/http'

vi.mock('element-plus', () => ({ ElMessage: { error: vi.fn() } }))

function mockOkAdapter(payload: unknown = { ok: true }) {
  const calls: InternalAxiosRequestConfig[] = []
  http.defaults.adapter = async (config) => {
    calls.push(config)
    return {
      data: { code: 0, data: payload },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  return calls
}

describe('Analytics 经营看板规则与接口契约', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('毛利权限隔离判定、比率与首复时长格式化正确', () => {
    expect(hasAnalyticsProfitAccess(['analytics:dashboard:query'])).toBe(false)
    expect(hasAnalyticsProfitAccess(['order:cost:query'])).toBe(true)
    expect(hasAnalyticsProfitAccess(['analytics:profit:query'])).toBe(true)

    expect(
      isFinanceProfitAvailable({
        baseCurrency: 'CNY',
        orderCount: 5,
        totalOrderBaseAmount: 100000,
        standardSkuBaseAmount: 70000,
        customOemBaseAmount: 30000,
        deliveredBaseAmount: 60000,
        netReceivedBaseAmount: 55000,
        receivableDueBaseAmount: 45000,
        receivableOverdueBaseAmount: 5000,
        refundBaseAmount: 0,
        estimatedProfitBaseAmount: null,
        totalCostBaseAmount: null,
        costCompletenessRate: null,
      }),
    ).toBe(false)

    expect(
      isFinanceProfitAvailable({
        baseCurrency: 'CNY',
        orderCount: 5,
        totalOrderBaseAmount: 100000,
        standardSkuBaseAmount: 70000,
        customOemBaseAmount: 30000,
        deliveredBaseAmount: 60000,
        netReceivedBaseAmount: 55000,
        receivableDueBaseAmount: 45000,
        receivableOverdueBaseAmount: 5000,
        refundBaseAmount: 0,
        estimatedProfitBaseAmount: 26000,
        costCompletenessRate: 0.8,
      }),
    ).toBe(true)

    expect(formatAnalyticsPercent(null)).toBe('-')
    expect(formatAnalyticsPercent(0.325)).toBe('32.5%')
    expect(formatAnalyticsPercent(48.2)).toBe('48.2%')

    expect(formatResponseDuration(null)).toBe('-')
    expect(formatResponseDuration(42)).toBe('42 秒')
    expect(formatResponseDuration(900)).toBe('15.0 分钟')
    expect(formatResponseDuration(7200)).toBe('2.0 小时')
  })

  it('老板经营看板四大视图、受控下钻与快照重算接口路径正确', async () => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    const calls = mockOkAdapter({ list: [], total: 0 })

    const query = {
      startDate: '2026-11-12',
      endDate: '2026-12-11',
      timezone: 'Asia/Shanghai',
      siteIds: ['site-1'],
    }

    await getAnalyticsOpsHealthApi(query)
    await getAnalyticsFunnelApi(query)
    await getAnalyticsFinanceApi(query)
    await getAnalyticsLifecycleApi(query)
    await getAnalyticsDrilldownApi({
      ...query,
      metricKey: ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_REPURCHASE_DIRECT,
      pageNo: 1,
      pageSize: 20,
    })
    await rebuildAnalyticsSnapshotsApi({
      startDate: '2026-12-01',
      endDate: '2026-12-11',
      siteIds: ['site-1'],
    })

    expect(calls.map(c => `${c.method?.toUpperCase()} ${c.url}`)).toEqual([
      'GET /analytics/ops-health',
      'GET /analytics/funnel',
      'GET /analytics/finance',
      'GET /analytics/lifecycle',
      'GET /analytics/drilldown',
      'POST /analytics/snapshots/rebuild',
    ])
    expect(calls[4].params).toMatchObject({
      metricKey: ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_REPURCHASE_DIRECT,
      timezone: 'Asia/Shanghai',
      pageNo: 1,
      pageSize: 20,
    })
  })
})
