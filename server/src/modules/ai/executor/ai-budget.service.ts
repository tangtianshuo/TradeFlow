/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 任务与聊天共享员工月度用量，调用前领取、调用后按实际 token 结算
 */
import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { DataSource } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'

// 每千 token 0.002 元，按整数用量比较避免浮点舍入。
const TOKENS_PER_YUAN = 500000

@Injectable()
export class AiBudgetService {
  constructor(private readonly db: DataSource) {}

  async run<T extends { usage: { promptTokens: number, completionTokens: number } }>(worker: AiWorkerEntity, call: () => Promise<T>): Promise<T> {
    const claim = randomUUID()
    const limit = Math.round(Number(worker.monthlyBudget ?? 0) * TOKENS_PER_YUAN)
    // 不在网络调用期间持有事务。租期超过模型请求 120 秒超时，崩溃后可重新领取。
    const acquire = () => this.db.query<{ month: string, tokens: string }[]>(`
      INSERT INTO ai_monthly_usage (worker_id, month_start, claim_id, claim_until)
      VALUES ($1, date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai')::date, $2, now() + interval '3 minutes')
      ON CONFLICT (worker_id, month_start) DO UPDATE SET claim_id = EXCLUDED.claim_id, claim_until = EXCLUDED.claim_until
      WHERE ai_monthly_usage.claim_until IS NULL OR ai_monthly_usage.claim_until < now()
      RETURNING month_start::text AS month, tokens`, [worker.id, claim])
    let [row] = await acquire()
    // 仅等待预算租约，不重放已经执行过的模型或工具步骤。
    const deadline = Date.now() + 185_000
    while (!row && Date.now() < deadline) {
      await delay(1000)
      ;[row] = await acquire()
    }
    if (!row)
      throw businessError('该员工正在调用模型，请稍后重试')
    let used = 0
    const exceeded = () => businessError(AiErrorCode.CHAT_BUDGET_EXCEEDED.message, { code: AiErrorCode.CHAT_BUDGET_EXCEEDED })
    try {
      if (limit && Number(row.tokens) >= limit)
        throw exceeded()
      const result = await call()
      used = result.usage.promptTokens + result.usage.completionTokens
      if (limit && Number(row.tokens) + used > limit)
        throw exceeded()
      return result
    }
    finally {
      await this.db.query(`UPDATE ai_monthly_usage SET tokens = tokens + $3,
        claim_id = CASE WHEN claim_id = $4 THEN NULL ELSE claim_id END,
        claim_until = CASE WHEN claim_id = $4 THEN NULL ELSE claim_until END
        WHERE worker_id = $1 AND month_start = $2`, [worker.id, row.month, used, claim])
    }
  }
}
