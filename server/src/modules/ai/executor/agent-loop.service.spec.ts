import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { AgentLoopService } from './agent-loop.service'
import { AiBudgetService } from './ai-budget.service'
import { AiToolRegistry, REPORT_TOOL_NAME } from './ai-tool.registry'
import type { AiTool } from './ai-tool.registry'
import type { DeepseekClient } from './deepseek.client'
import { AI_TASK_STATUS, AI_TASK_STEP_LIMIT } from '../ai.constants'
import type { AiApprovalService } from '../approval/approval.service'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { AiSkillService } from '../skill/ai-skill.service'
import type { AiTaskService } from '../task/task.service'

const TASK_ID = '00000000-0000-4000-8000-000000005041'
const WORKER_ID = '00000000-0000-4000-8000-000000005042'

function buildTask(overrides: Partial<AiTaskEntity> = {}): AiTaskEntity {
  const task = new AiTaskEntity()
  task.id = TASK_ID
  task.workerId = WORKER_ID
  task.title = '起草询盘回复'
  task.goal = '阅读询盘并起草报价回复'
  task.status = AI_TASK_STATUS.DRAFT
  task.triggerType = 0
  task.bizRef = null
  task.requireApproval = false
  task.resultSummary = null
  task.tokenInput = 0
  task.tokenOutput = 0
  task.stepCount = 0
  task.finishedAt = null
  task.lastError = null
  Object.assign(task, overrides)
  return task
}

function buildWorker(overrides: Partial<AiWorkerEntity> = {}): AiWorkerEntity {
  const worker = new AiWorkerEntity()
  worker.id = WORKER_ID
  worker.name = '询盘分诊员'
  worker.roleDesc = ''
  worker.ownerUserId = '00000000-0000-4000-8000-000000005001'
  worker.userId = '00000000-0000-4000-8000-000000005002'
  worker.roleId = '00000000-0000-4000-8000-000000005003'
  worker.modelProviderId = null
  worker.monthlyBudget = null
  worker.status = true
  Object.assign(worker, overrides)
  return worker
}

/** 迷你工具注册表桩：只带 report_result 与一个可注入的假只读工具 */
function makeToolRegistry(lookupTool?: AiTool): AiToolRegistry {
  const tools: AiTool[] = [
    ...(lookupTool ? [lookupTool] : []),
    {
      spec: {
        name: REPORT_TOOL_NAME,
        description: '提交结论',
        parameters: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] },
      },
      execute: args => Promise.resolve({
        summary: typeof args.summary === 'string' ? args.summary : '',
        reported: true,
      }),
    },
  ]
  return {
    authorized: () => Promise.resolve(tools),
    get: (name: string) => tools.find(tool => tool.spec.name === name),
    specs: () => tools.map(tool => tool.spec),
  } as unknown as AiToolRegistry
}

describe('AgentLoopService（步进循环、熔断与审批冻结）', () => {
  let service: AgentLoopService
  let task: AiTaskEntity
  let taskRepo: Repository<AiTaskEntity>
  let appendEvent: jest.Mock<(
    taskId: string,
    payload: Record<string, unknown>,
    eventType: 'text' | 'tool_call' | 'tool_result' | 'approval' | 'error' | 'system',
  ) => Promise<void>>
  let createPending: jest.Mock<AiApprovalService['createPending']>
  let chat: jest.Mock<DeepseekClient['chat']>

  beforeEach(() => {
    task = buildTask()
    taskRepo = {
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
      findOne: jest.fn(() => Promise.resolve(task)),
      save: jest.fn((entity: AiTaskEntity) => Promise.resolve(entity)),
      createQueryBuilder: jest.fn(() => {
        throw new Error('预算查询不应在无预算场景触发')
      }),
    } as unknown as Repository<AiTaskEntity>
    appendEvent = jest.fn(() => Promise.resolve())
    createPending = jest.fn(() => Promise.resolve('approval-id'))
    chat = jest.fn<DeepseekClient['chat']>()

    const client = {
      resolveModelConfig: jest.fn(() => Promise.resolve({ baseUrl: 'https://api.test', apiKey: 'k', model: 'deepseek-test' })),
      chat,
    } as unknown as DeepseekClient

    const taskService = {
      getExistsTask: jest.fn(() => Promise.resolve(task)),
      assertTransition: jest.fn(),
      appendEvent,
    } as unknown as AiTaskService
    const approvalService = { createPending } as unknown as AiApprovalService

    service = new AgentLoopService(
      taskRepo,
      {
        findOne: jest.fn(() => Promise.resolve(buildWorker())),
      } as unknown as Repository<AiWorkerEntity>,
      {} as Repository<AiApprovalEntity>,
      client,
      makeToolRegistry(),
      { run: (_worker: unknown, call: () => unknown) => call() } as unknown as AiBudgetService,
      { getEnabledInstructions: () => Promise.resolve([]) } as unknown as AiSkillService,
      taskService,
      approvalService,
    )
  })

  it('直接给出最终答复时应完成任务并回写结论', async () => {
    chat.mockResolvedValue({
      content: '询盘已分析，回复草稿见结论。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 100, completionTokens: 50 },
    })
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('询盘已分析，回复草稿见结论。')
    expect(task.tokenInput).toBe(100)
    expect(task.tokenOutput).toBe(50)
  })

  it('requireApproval 任务完成执行后应冻结待审批并创建审批单', async () => {
    task.requireApproval = true
    chat.mockResolvedValue({
      content: '草稿全文……',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 10 },
    })
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.AWAITING_APPROVAL)
    expect(createPending).toHaveBeenCalledWith(TASK_ID, WORKER_ID, expect.objectContaining({ kind: 'task_report' }))
    expect(task.resultSummary).toBeNull()
  })

  it('模型返回工具调用应执行工具并回写事件，report_result 收尾', async () => {
    chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'call-1', name: 'query_orders', arguments: '{"keyword":"SO-1"}' }],
        finishReason: 'tool_calls',
        usage: { promptTokens: 10, completionTokens: 10 },
      })
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'call-2', name: REPORT_TOOL_NAME, arguments: '{"summary":"订单状态已查明"}' }],
        finishReason: 'tool_calls',
        usage: { promptTokens: 10, completionTokens: 10 },
      })

    const lookupTool: AiTool = {
      spec: { name: 'query_orders', description: '查订单', parameters: { type: 'object', properties: {} } },
      execute: () => Promise.resolve({ orders: [{ orderNo: 'SO-1' }] }),
    }
    ;(service as unknown as { toolRegistry: AiToolRegistry }).toolRegistry = makeToolRegistry(lookupTool)

    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('订单状态已查明')
    const eventTypes = appendEvent.mock.calls.map(call => call[2])
    expect(eventTypes).toContain('tool_call')
    expect(eventTypes).toContain('tool_result')
    expect(eventTypes).toContain('text')
  })

  it('模型持续调用非收尾工具应在步数上限处熔断', async () => {
    chat.mockResolvedValue({
      content: null,
      toolCalls: [{ id: 'call-x', name: 'query_orders', arguments: '{}' }],
      finishReason: 'tool_calls',
      usage: { promptTokens: 10, completionTokens: 10 },
    })
    const lookupTool: AiTool = {
      spec: { name: 'query_orders', description: '查订单', parameters: { type: 'object', properties: {} } },
      execute: () => Promise.resolve({ orders: [] }),
    }
    ;(service as unknown as { toolRegistry: AiToolRegistry }).toolRegistry = makeToolRegistry(lookupTool)

    await expect(service.run(TASK_ID)).rejects.toMatchObject({
      code: AiErrorCode.EXECUTOR_STEP_EXCEEDED.code,
    })
    expect(task.stepCount).toBe(AI_TASK_STEP_LIMIT)
  })

  it('非草稿状态的任务应跳过执行（Outbox 重放幂等保护）', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.RUNNING)
    expect(chat).not.toHaveBeenCalled()
  })
})
