import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, Repository } from 'typeorm'

import { AiTaskService } from './task.service'
import type { OutboxService } from '../../../worker/outbox.service'
import { AI_TASK_STATUS, AI_TASK_TRIGGER } from '../ai.constants'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEventEntity } from '../entities/ai-task-event.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { AiWorkerService } from '../worker/worker.service'
import type { TaskCreateDto } from './dto/task.dto'

const WORKER_ID = '00000000-0000-4000-8000-000000002021'
const TASK_ID = '00000000-0000-4000-8000-000000002022'

function buildTask(overrides: Partial<AiTaskEntity> = {}): AiTaskEntity {
  const task = new AiTaskEntity()
  task.id = TASK_ID
  task.workerId = WORKER_ID
  task.title = '起草询盘回复'
  task.goal = '阅读询盘并起草报价回复'
  task.status = AI_TASK_STATUS.DRAFT
  task.triggerType = AI_TASK_TRIGGER.MANUAL
  task.requireApproval = false
  task.tokenInput = 0
  task.tokenOutput = 0
  task.stepCount = 0
  task.finishedAt = null
  task.lastError = null
  Object.assign(task, overrides)
  return task
}

describe('AiTaskService（状态机与派单入队）', () => {
  let service: AiTaskService
  let tasks: AiTaskEntity[]
  let outboxEnqueue: jest.Mock<(input: unknown, manager?: unknown) => Promise<unknown>>
  let workerEnabled: boolean
  let taskSave: jest.Mock<(entity: AiTaskEntity) => Promise<AiTaskEntity>>

  beforeEach(() => {
    tasks = []
    workerEnabled = true
    outboxEnqueue = jest.fn(() => Promise.resolve({ task: {}, deduplicated: false }))
    taskSave = jest.fn((entity: AiTaskEntity) => {
      if (!entity.id) {
        entity.id = `00000000-0000-4000-8000-${String(tasks.length + 1).padStart(12, '0')}`
      }
      tasks.push(entity)
      return Promise.resolve(entity)
    })

    const taskRepo = {
      findOne: jest.fn((criteria: { where: { id: string } }) =>
        Promise.resolve(tasks.find(task => task.id === criteria.where.id) ?? null)),
      find: jest.fn(({ where: { status } }: { where: { status: number } }) =>
        Promise.resolve(tasks.filter(task => task.parentTaskId && task.status === status))),
      save: taskSave,
      create: (entity: Partial<AiTaskEntity>) => ({ ...entity }) as AiTaskEntity,
    } as unknown as Repository<AiTaskEntity>
    const eventRepo = {
      createQueryBuilder: jest.fn(() => ({
        select: () => ({
          where: () => ({
            getRawOne: () => Promise.resolve({ max: 0 }),
          }),
        }),
      })),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
      create: (entity: Partial<AiTaskEventEntity>) => ({ ...entity }) as AiTaskEventEntity,
    } as unknown as Repository<AiTaskEventEntity>
    const approvalRepo = { update: jest.fn() } as unknown as Repository<AiApprovalEntity>
    const workerRepo = {
      findOne: jest.fn(() => Promise.resolve({ id: WORKER_ID, name: '询盘分诊员', ownerUserId: 'owner', status: workerEnabled })),
    } as unknown as Repository<AiWorkerEntity>

    const dataSource = {
      transaction: async <T>(work: (manager: { query: unknown, getRepository: (entity: unknown) => object }) => Promise<T>): Promise<T> =>
        work({ query: jest.fn(), getRepository: entity => entity === AiWorkerEntity ? workerRepo : entity === AiTaskEventEntity ? eventRepo : entity === AiApprovalEntity ? approvalRepo : taskRepo }),
    } as unknown as DataSource

    service = new AiTaskService(
      taskRepo,
      eventRepo,
      approvalRepo,
      workerRepo,
      { enqueue: outboxEnqueue } as unknown as OutboxService,
      dataSource,
      { executionAccess: jest.fn() } as unknown as AiWorkerService,
    )
  })

  it('派单应同事务入队 Outbox（幂等键与连接隔离键正确）', async () => {
    const dto: TaskCreateDto = { workerId: WORKER_ID, title: '起草询盘回复', goal: '生成报价回复', requireApproval: true }
    const id = await service.create(dto, 'owner')
    expect(id).toBeTruthy()
    expect(outboxEnqueue).toHaveBeenCalledTimes(1)
    const input = outboxEnqueue.mock.calls[0]?.[0] as Record<string, unknown>
    expect(input.taskType).toBe('ai.task.dispatch')
    expect(input.idempotencyKey).toBe(`ai-task:${id}:run`)
    expect(input.connectionKey).toBe(`ai-worker:${WORKER_ID}`)
  })

  it('派单给停用员工时应拒绝', async () => {
    workerEnabled = false
    await expect(service.create({ workerId: WORKER_ID, title: 't', goal: 'g' }, 'owner')).rejects.toMatchObject({
      code: AiErrorCode.WORKER_DISABLED.code,
    })
  })

  it('非主人不能读回放或撤单', async () => {
    tasks.push(buildTask())
    await expect(service.getDetail(TASK_ID, 'other')).rejects.toThrow('仅员工主人')
    await expect(service.cancel(TASK_ID, 'other')).rejects.toThrow('仅员工主人')
  })

  it('草稿任务可撤单并落终态时间', async () => {
    tasks.push(buildTask())
    await service.cancel(TASK_ID, 'owner')
    expect(tasks[0].status).toBe(AI_TASK_STATUS.CANCELLED)
    expect(tasks[0].finishedAt).not.toBeNull()
  })

  it('已完成任务不可撤单（非法迁移拒绝）', async () => {
    tasks.push(buildTask({ status: AI_TASK_STATUS.COMPLETED }))
    await expect(service.cancel(TASK_ID, 'owner')).rejects.toMatchObject({
      code: AiErrorCode.TASK_STATUS_INVALID.code,
    })
  })

  it('状态机应拒绝表中未登记的迁移', () => {
    expect(() => service.assertTransition(AI_TASK_STATUS.DRAFT, AI_TASK_STATUS.COMPLETED)).toThrow()
    expect(() => service.assertTransition(AI_TASK_STATUS.RUNNING, AI_TASK_STATUS.DRAFT)).toThrow()
  })

  it('appendEvent 记录 tool_call 时应尽力向全局流推送 task.progress 事件', async () => {
    tasks.push(buildTask({ status: AI_TASK_STATUS.RUNNING, stepCount: 3, conversationId: '00000000-0000-4000-8000-000000002099' }))
    const notifyMock = jest.fn(() => Promise.resolve([]))
    await service.appendEvent(
      TASK_ID,
      { tool: 'inspect_sites_ops', arguments: '{}' },
      'tool_call',
      {
        query: notifyMock,
        getRepository: (entity: unknown) => {
          if (entity === AiTaskEntity)
            return (service as unknown as { taskRepository: object }).taskRepository
          if (entity === AiWorkerEntity)
            return (service as unknown as { workerRepository: object }).workerRepository
          return (service as unknown as { eventRepository: object }).eventRepository
        },
      } as never,
    )
    expect(notifyMock).toHaveBeenCalledTimes(1)
    const rawPayload = (notifyMock.mock.calls[0] as unknown as [string, string[]])[1][0]
    const parsed = JSON.parse(rawPayload) as { userId: string, event: Record<string, unknown> }
    expect(parsed.userId).toBe('owner')
    expect(parsed.event).toMatchObject({
      type: 'task.progress',
      taskId: TASK_ID,
      conversationId: '00000000-0000-4000-8000-000000002099',
      stepCount: 3,
      tool: 'inspect_sites_ops',
    })
  })
})
