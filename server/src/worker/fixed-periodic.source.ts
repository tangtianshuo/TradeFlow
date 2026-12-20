/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 内置固定窗口周期任务来源：SLA 扫描每 5 分钟，补货扫描 / GSC 同步 / 应收逾期检查每日一次（UTC 口径）
 */
import { Injectable } from '@nestjs/common'

import type { PeriodicTaskDraft, OutboxPeriodicSource } from './periodic-task.interface'
import { AI_OUTBOX_TASKS } from '../modules/ai/ai.constants'
import { CRM_OUTBOX_TASKS } from '../modules/crm/crm.constants'
import { GROWTH_OUTBOX_TASKS } from '../modules/growth/growth.constants'
import { ORDER_OUTBOX_TASKS } from '../modules/order/order.constants'

/** SLA 临期预警与超时改派的扫描周期：5 分钟 */
const SLA_SCAN_INTERVAL_MS = 5 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** UTC 时间桶：5 分钟窗口用 `yyyyMMddTHHmm`（分钟对齐 5），每日窗口用 `yyyyMMdd` */
function bucketKey(now: Date, windowMs: number): string {
  const floored = Math.floor(now.getTime() / windowMs) * windowMs
  const date = new Date(floored)
  const ymd = date.toISOString().slice(0, 10).replaceAll('-', '')
  return windowMs >= DAY_MS ? ymd : `${ymd}T${date.toISOString().slice(11, 16).replaceAll(':', '')}`
}

@Injectable()
export class FixedWindowPeriodicSource implements OutboxPeriodicSource {
  readonly name = 'fixed-window'

  listDueTasks(now: Date): Promise<PeriodicTaskDraft[]> {
    // 同步枚举固定窗口，签名保持与异步来源一致（邮箱来源需查库）
    const nowIso = now.toISOString()
    return Promise.resolve([
      {
        taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
        idempotencyKey: `ai:approval:expire:${bucketKey(now, SLA_SCAN_INTERVAL_MS)}`,
        payload: { action: 'expire' },
      },
      {
        taskType: CRM_OUTBOX_TASKS.SLA_CHECK,
        idempotencyKey: `crm:sla:cron:${bucketKey(now, SLA_SCAN_INTERVAL_MS)}`,
        payload: { now: nowIso },
      },
      {
        taskType: CRM_OUTBOX_TASKS.RECOMMENDATION_SCAN_DUE,
        idempotencyKey: `crm:reco:cron:${bucketKey(now, DAY_MS)}`,
        payload: { now: nowIso },
      },
      {
        taskType: GROWTH_OUTBOX_TASKS.GSC_SYNC,
        idempotencyKey: `growth:gsc:cron:${bucketKey(now, DAY_MS)}`,
        payload: { now: nowIso },
      },
      {
        // 幂等键沿用设计约定的 order:ar:check:{dateStr}
        taskType: ORDER_OUTBOX_TASKS.RECEIVABLE_OVERDUE_CHECK,
        idempotencyKey: `order:ar:check:${bucketKey(now, DAY_MS)}`,
        payload: { now: nowIso },
      },
    ])
  }
}
