import { describe, expect, it, jest } from '@jest/globals'

import { AiBudgetService } from './ai-budget.service'
import { AiWorkerEntity } from '../entities/ai-worker.entity'

describe('员工月度预算', () => {
  it('员工短暂忙碌时只重试租约，模型只调用一次', async () => {
    const query = jest.fn<() => Promise<unknown[]>>().mockResolvedValueOnce([]).mockResolvedValue([{ month: '2026-12-01', tokens: '0' }])
    const service = new AiBudgetService({ query } as never)
    const call = jest.fn(() => Promise.resolve({ usage: { promptTokens: 1, completionTokens: 2 } }))
    await service.run(new AiWorkerEntity(), call)
    expect(query).toHaveBeenCalledTimes(3)
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('实际消耗只结算一次，恰好用完后阻止下一次请求，超限仍记账', async () => {
    let tokens = 0
    const db = {
      query: (sql: string, args: unknown[]) => {
        if (sql.startsWith('UPDATE'))
          tokens += Number(args[2])
        return Promise.resolve([{ tokens: String(tokens), month: '2026-12-01' }])
      },
    }
    const service = new AiBudgetService(db as never)
    const worker = Object.assign(new AiWorkerEntity(), { monthlyBudget: '0.01' })
    const call = jest.fn(() => Promise.resolve({ usage: { promptTokens: 2000, completionTokens: 500 } }))
    await service.run(worker, call)
    await service.run(worker, call)
    await expect(service.run(worker, call)).rejects.toThrow()
    expect(call).toHaveBeenCalledTimes(2)
    expect(tokens).toBe(5000)
    tokens = 3000
    await expect(service.run(worker, call)).rejects.toThrow()
    expect(tokens).toBe(5500)
  })
})
