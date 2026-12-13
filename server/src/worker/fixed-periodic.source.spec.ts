import { describe, expect, it } from '@jest/globals'

import { FixedWindowPeriodicSource } from './fixed-periodic.source'

describe('FixedWindowPeriodicSource', () => {
  const source = new FixedWindowPeriodicSource()

  it('SLA 扫描应按 5 分钟窗口对齐生成幂等键', async () => {
    const drafts = await source.listDueTasks(new Date('2026-12-13T08:07:32Z'))
    const sla = drafts.find(draft => draft.taskType === 'crm.sla.check')
    expect(sla?.idempotencyKey).toBe('crm:sla:cron:20261213T0805')
    expect(sla?.payload).toEqual({ now: '2026-12-13T08:07:32.000Z' })
  })

  it('每日任务应使用 UTC 日期桶，应收逾期沿用设计约定幂等键', async () => {
    const drafts = await source.listDueTasks(new Date('2026-12-13T23:59:00Z'))
    const reco = drafts.find(draft => draft.taskType === 'crm.recommendation.scan_due')
    const gsc = drafts.find(draft => draft.taskType === 'growth.gsc.sync')
    const overdue = drafts.find(draft => draft.taskType === 'order.receivable.overdue_check')
    expect(reco?.idempotencyKey).toBe('crm:reco:cron:20261213')
    expect(gsc?.idempotencyKey).toBe('growth:gsc:cron:20261213')
    expect(overdue?.idempotencyKey).toBe('order:ar:check:20261213')
  })

  it('跨日相邻时刻应落入不同日期桶', async () => {
    const before = await source.listDueTasks(new Date('2026-12-13T23:59:59Z'))
    const after = await source.listDueTasks(new Date('2026-12-14T00:00:01Z'))
    const beforeGsc = before.find(draft => draft.taskType === 'growth.gsc.sync')
    const afterGsc = after.find(draft => draft.taskType === 'growth.gsc.sync')
    expect(beforeGsc?.idempotencyKey).not.toBe(afterGsc?.idempotencyKey)
  })
})
