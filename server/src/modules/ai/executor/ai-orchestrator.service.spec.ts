import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { AiBudgetService } from './ai-budget.service'
import { AiOrchestratorService } from './ai-orchestrator.service'
import { DeepseekClient } from './deepseek.client'
import type { OutboxService } from '../../../worker/outbox.service'
import { AI_TASK_RUN_KEY_PREFIX, AI_TASK_STATUS } from '../ai.constants'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import type { AiSkillService } from '../skill/ai-skill.service'
import { advancePlan } from '../task/task-progress'
import type { AiTaskService } from '../task/task.service'

const PARENT_ID = '00000000-0000-4000-8000-000000009041'
const WORKER_ID = '00000000-0000-4000-8000-000000009042'

function buildTask(overrides: Partial<AiTaskEntity> = {}): AiTaskEntity {
  const task = new AiTaskEntity()
  task.id = PARENT_ID
  task.workerId = WORKER_ID
  task.title = '竞品调研汇总'
  task.goal = '调研多竞品并出对比报告'
  task.status = AI_TASK_STATUS.DRAFT
  task.triggerType = 0
  task.bizRef = null
  task.conversationId = null
  task.requireApproval = true
  task.parentTaskId = null
  task.planOrder = null
  task.orchestration = true
  task.tokenInput = 0
  task.tokenOutput = 0
  task.stepCount = 0
  Object.assign(task, overrides)
  return task
}

function buildWorker(): AiWorkerEntity {
  const worker = new AiWorkerEntity()
  worker.id = WORKER_ID
  worker.name = '调研员'
  worker.roleDesc = ''
  worker.modelProviderId = null
  return worker
}

describe('AiOrchestratorService（长程任务分解与唤醒链）', () => {
  let service: AiOrchestratorService
  let advance: (id: string) => Promise<void>
  let children: AiTaskEntity[]
  let notifications: string[]
  let chat: jest.Mock<DeepseekClient['chat']>
  let enqueued: { idempotencyKey: string, payload: Record<string, unknown> }[]
  let appendEvent: jest.Mock<(taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void>>
  /** 子任务仓储内存态（唤醒链查询用；首元素固定为父任务） */
  let tasks: AiTaskEntity[]

  beforeEach(() => {
    notifications = []
    children = []
    tasks = [buildTask()]
    enqueued = []
    chat = jest.fn<DeepseekClient['chat']>()
    appendEvent = jest.fn<(taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void>>()

    const childRepo = {
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
      findOne: jest.fn(() => Promise.resolve(buildWorker())),
      create: (entity: Partial<AiTaskEntity>) => {
        const row = { ...entity } as AiTaskEntity
        if (!row.id)
          row.id = `00000000-0000-4000-8000-${String(children.length + 1).padStart(12, '0')}`
        return row
      },
      save: jest.fn((entity: AiTaskEntity) => {
        children.push(entity)
        tasks.push(entity)
        return Promise.resolve(entity)
      }),
    }
    const taskRepo = {
      findOne: jest.fn(({ where: { id } }: { where: { id: string } }) =>
        Promise.resolve(tasks.find(row => row.id === id) ?? null)),
      find: jest.fn(({ where: { parentTaskId }, order }: { where: { parentTaskId: string }, order?: Record<string, string> }) => {
        const rows = tasks.filter(row => row.parentTaskId === parentTaskId)
        return Promise.resolve(order?.planOrder === 'ASC' ? [...rows].sort((a, b) => (a.planOrder ?? 0) - (b.planOrder ?? 0)) : rows)
      }),
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
      manager: {
        transaction: async <T>(work: (manager: { getRepository: (entity: unknown) => object }) => Promise<T>): Promise<T> =>
          work({
            getRepository: () => childRepo,
            query: (_sql: string, args: string[]) => notifications.push(args[0]),
          } as never),
      },
    } as unknown as Repository<AiTaskEntity>

    const outbox = { enqueue: jest.fn((entry: { idempotencyKey: string, payload: Record<string, unknown> }) => {
      enqueued.push(entry)
      return Promise.resolve()
    }) } as unknown as OutboxService
    advance = id => advancePlan({ getRepository: () => taskRepo } as never, outbox, tasks.find(t => t.id === id)!)
    service = new AiOrchestratorService(
      taskRepo,
      { resolveModelConfig: jest.fn(() => Promise.resolve({ baseUrl: 'https://api.test', apiKey: 'k', model: 'm' })), chat } as unknown as DeepseekClient,
      { run: (_worker: unknown, call: () => unknown) => call() } as unknown as AiBudgetService,
      outbox,
      { getEnabledSkills: () => Promise.resolve({ instructions: [], toolHints: [] }) } as unknown as AiSkillService,
      { appendEvent } as unknown as AiTaskService,
    )
  })

  it('分解成功：子任务按序落库、派发首个、事件留档', async () => {
    chat.mockResolvedValue({
      content: '[{"title":"竞品A调研","goal":"查询竞品A信息"},{"title":"竞品B调研","goal":"查询竞品B信息"},{"title":"汇总对比","goal":"整合两份调研"}]',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 50, completionTokens: 30 },
    })
    const count = await service.planAndSpawn(buildTask({ status: AI_TASK_STATUS.PLANNING }), buildWorker())
    expect(count).toBe(3)
    expect(notifications).toEqual([expect.stringContaining('等待子任务完成')])
    expect(children.map(child => child.planOrder)).toEqual([1, 2, 3])
    expect(children.every(child => child.parentTaskId === PARENT_ID && child.status === AI_TASK_STATUS.DRAFT && child.requireApproval === false)).toBe(true)
    expect(enqueued).toHaveLength(1)
    expect(enqueued[0].idempotencyKey).toBe(`${AI_TASK_RUN_KEY_PREFIX}${children[0].id}:run`)
    expect(enqueued[0].payload).toEqual({ taskId: children[0].id, action: 'run' })
    expect(appendEvent).toHaveBeenCalledWith(PARENT_ID, expect.objectContaining({ message: expect.stringContaining('3 个子任务') }), 'system', expect.anything())
  })

  it('分解清单超上限时截断到 8 个', async () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ title: `子任务${index}`, goal: `目标${index}` }))
    chat.mockResolvedValue({ content: JSON.stringify(items), toolCalls: [], finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 10 } })
    const count = await service.planAndSpawn(buildTask({ status: AI_TASK_STATUS.PLANNING }), buildWorker())
    expect(count).toBe(8)
  })

  it('分解输出非 JSON 时回退直接执行（返回 0 并留事件）', async () => {
    chat.mockResolvedValue({ content: '我建议直接执行这个任务。', toolCalls: [], finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 5 } })
    const count = await service.planAndSpawn(buildTask({ status: AI_TASK_STATUS.PLANNING }), buildWorker())
    expect(count).toBe(0)
    expect(children).toHaveLength(0)
    expect(appendEvent).toHaveBeenCalledWith(PARENT_ID, expect.objectContaining({ message: expect.stringContaining('回退直接执行') }), 'system')
  })

  it('规划模型调用抛错时不冒泡（返回 0 回退）', async () => {
    chat.mockRejectedValue(new Error('模型超时'))
    const count = await service.planAndSpawn(buildTask({ status: AI_TASK_STATUS.PLANNING }), buildWorker())
    expect(count).toBe(0)
    expect(enqueued).toHaveLength(0)
  })

  it('子任务终态唤醒链：存在草稿兄弟则串行入队下一个', async () => {
    tasks[0].status = AI_TASK_STATUS.RUNNING
    const done = buildTask({ id: '00000000-0000-4000-8000-000000009101', parentTaskId: PARENT_ID, planOrder: 1, status: AI_TASK_STATUS.COMPLETED })
    const draft = buildTask({ id: '00000000-0000-4000-8000-000000009102', parentTaskId: PARENT_ID, planOrder: 2 })
    tasks.push(done, draft)
    await advance(done.id)
    expect(enqueued).toHaveLength(1)
    expect(enqueued[0].payload).toEqual({ taskId: draft.id, action: 'run' })
  })

  it('待审批时不提前派发，拒绝后才继续', async () => {
    tasks[0].status = AI_TASK_STATUS.RUNNING
    const pending = buildTask({ id: 'first', parentTaskId: PARENT_ID, planOrder: 1, status: AI_TASK_STATUS.AWAITING_APPROVAL })
    tasks.push(pending, buildTask({ id: 'next', parentTaskId: PARENT_ID, planOrder: 2 }))
    await advance('first')
    expect(enqueued).toHaveLength(0)
    pending.status = AI_TASK_STATUS.CANCELLED
    await advance('first')
    expect(enqueued[0].payload).toEqual({ taskId: 'next', action: 'run' })
  })

  it('子任务全部终态后入队父任务汇总', async () => {
    tasks[0].status = AI_TASK_STATUS.RUNNING
    const done1 = buildTask({ id: '00000000-0000-4000-8000-000000009103', parentTaskId: PARENT_ID, planOrder: 1, status: AI_TASK_STATUS.COMPLETED })
    const done2 = buildTask({ id: '00000000-0000-4000-8000-000000009104', parentTaskId: PARENT_ID, planOrder: 2, status: AI_TASK_STATUS.FAILED, lastError: '模型失败' })
    tasks.push(done1, done2)
    await advance(done2.id)
    expect(enqueued).toHaveLength(1)
    expect(enqueued[0].idempotencyKey).toBe(`${AI_TASK_RUN_KEY_PREFIX}${PARENT_ID}:orchestrate`)
    expect(enqueued[0].payload).toEqual({ taskId: PARENT_ID, action: 'orchestrate' })
  })

  it('父任务已撤（非 RUNNING）时唤醒链不再推进', async () => {
    tasks[0].status = AI_TASK_STATUS.CANCELLED
    tasks.push(buildTask({ id: '00000000-0000-4000-8000-000000009105', parentTaskId: PARENT_ID, planOrder: 1, status: AI_TASK_STATUS.COMPLETED }))
    await advance('00000000-0000-4000-8000-000000009105')
    expect(enqueued).toHaveLength(0)
  })

  it('顶层任务（无 parentTaskId）唤醒链直接返回', async () => {
    tasks.push(buildTask({ id: '00000000-0000-4000-8000-000000009106', status: AI_TASK_STATUS.COMPLETED }))
    await advance('00000000-0000-4000-8000-000000009106')
    expect(enqueued).toHaveLength(0)
  })

  it('汇总调用产出结论并回写 token 计量', async () => {
    chat.mockResolvedValue({ content: '  两个竞品对比结论：A 在价格上占优，B 在交付上更快。  ', toolCalls: [], finishReason: 'stop', usage: { promptTokens: 80, completionTokens: 40 } })
    const task = buildTask({ status: AI_TASK_STATUS.RUNNING, tokenInput: 20, tokenOutput: 10 })
    const childrenOut = [
      buildTask({ id: '00000000-0000-4000-8000-000000009107', parentTaskId: PARENT_ID, planOrder: 1, status: AI_TASK_STATUS.COMPLETED, resultSummary: 'A 占优' }),
      buildTask({ id: '00000000-0000-4000-8000-000000009108', parentTaskId: PARENT_ID, planOrder: 2, status: AI_TASK_STATUS.FAILED, lastError: '查询失败' }),
    ]
    const summary = await service.summarize(task, buildWorker(), childrenOut)
    expect(summary).toBe('两个竞品对比结论：A 在价格上占优，B 在交付上更快。')
    expect(task.tokenInput).toBe(100)
    expect(task.tokenOutput).toBe(50)
  })

  it('汇总模型返回为空时抛模型失败错误', async () => {
    chat.mockResolvedValue({ content: '', toolCalls: [], finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 0 } })
    await expect(service.summarize(buildTask({ status: AI_TASK_STATUS.RUNNING }), buildWorker(), []))
      .rejects.toMatchObject({ code: expect.anything() })
  })
})
