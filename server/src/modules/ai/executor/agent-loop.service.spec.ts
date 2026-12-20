import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { createHash } from 'node:crypto'
import type { Repository } from 'typeorm'

import { AgentLoopService } from './agent-loop.service'
import { AiBudgetService } from './ai-budget.service'
import { AiToolRegistry, REPORT_TOOL_NAME, ScriptPendingApprovalError } from './ai-tool.registry'
import type { AiTool } from './ai-tool.registry'
import type { DeepseekClient } from './deepseek.client'
import { AI_TASK_STATUS, AI_TASK_STEP_LIMIT } from '../ai.constants'
import type { AiApprovalService } from '../approval/approval.service'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { AiSkillService } from '../skill/ai-skill.service'
import type { AiTaskService } from '../task/task.service'

const hash = (script: string) => createHash('sha256').update(script).digest('hex')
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
    checkAccess: jest.fn(),
    get: (name: string) => tools.find(tool => tool.spec.name === name),
    specs: () => tools.map(tool => tool.spec),
  } as unknown as AiToolRegistry
}

describe('AgentLoopService（步进循环、熔断与审批冻结）', () => {
  let service: AgentLoopService
  let task: AiTaskEntity
  let taskRepo: Repository<AiTaskEntity>
  /** 数据库侧任务状态影子：where status 条件按它判定命中，patch 同步演进（内存实体与库态独立） */
  let dbStatus: number
  let appendEvent: jest.Mock<(
    taskId: string,
    payload: Record<string, unknown>,
    eventType: 'text' | 'tool_call' | 'tool_result' | 'approval' | 'error' | 'system',
  ) => Promise<void>>
  let createPending: jest.Mock<AiApprovalService['createPending']>
  let findLatestApprovedScript: jest.Mock<AiApprovalService['findLatestApprovedScript']>
  let consumeApprovedScript: jest.Mock<AiApprovalService['consumeApprovedScript']>
  let sandboxExecute: jest.Mock<import('./sandbox/sandbox.client').AiSandboxClient['execute']>
  let chat: jest.Mock<DeepseekClient['chat']>
  let skillServiceStub: { getEnabledSkills: jest.Mock<AiSkillService['getEnabledSkills']> }
  let orchestratorStub: { planAndSpawn: jest.Mock<(task: AiTaskEntity, worker: AiWorkerEntity) => Promise<number>>, loadChildOutcomes: jest.Mock<(taskId: string) => Promise<AiTaskEntity[]>>, summarize: jest.Mock<(task: AiTaskEntity, worker: AiWorkerEntity, children: AiTaskEntity[]) => Promise<string>> }

  beforeEach(() => {
    task = buildTask()
    dbStatus = task.status
    taskRepo = {
      // where 条件含 status：与库侧影子状态不符时视为 0 行命中（领取失败的竞争语义）
      update: jest.fn((criteria: { status?: number }, patch?: Partial<AiTaskEntity>) => {
        const hit = criteria.status === undefined || criteria.status === dbStatus ? 1 : 0
        if (hit && patch?.status !== undefined)
          dbStatus = patch.status
        return Promise.resolve({ affected: hit })
      }),
      findOne: jest.fn(() => Promise.resolve(task)),
      save: jest.fn((entity: AiTaskEntity) => Promise.resolve(entity)),
      createQueryBuilder: jest.fn(() => {
        throw new Error('预算查询不应在无预算场景触发')
      }),
    } as unknown as Repository<AiTaskEntity>
    appendEvent = jest.fn(() => Promise.resolve())
    createPending = jest.fn(() => Promise.resolve('approval-id'))
    findLatestApprovedScript = jest.fn(() => Promise.resolve(null))
    consumeApprovedScript = jest.fn(() => Promise.resolve(true))
    sandboxExecute = jest.fn(() => Promise.resolve({ exitCode: 0, stdout: 'sandbox-ok', stderr: '', durationMs: 5, truncated: false }))
    chat = jest.fn<DeepseekClient['chat']>()
    skillServiceStub = {
      getEnabledSkills: jest.fn<AiSkillService['getEnabledSkills']>().mockResolvedValue({ instructions: [], toolHints: [] }),
    }
    orchestratorStub = {
      planAndSpawn: jest.fn(() => Promise.resolve(0)),
      loadChildOutcomes: jest.fn(() => Promise.resolve([])),
      summarize: jest.fn(() => Promise.resolve('汇总结论')),
    }

    const client = {
      resolveModelConfig: jest.fn(() => Promise.resolve({ baseUrl: 'https://api.test', apiKey: 'k', model: 'deepseek-test' })),
      chat,
    } as unknown as DeepseekClient

    const taskService = {
      getExistsTask: jest.fn(() => Promise.resolve(task)),
      assertTransition: jest.fn(),
      complete: (_id: string, summary: string) => {
        task.resultSummary = summary
        dbStatus = AI_TASK_STATUS.COMPLETED
        return Promise.resolve()
      },
      appendEvent,
    } as unknown as AiTaskService
    const approvalService = {
      createPending,
      findLatestApprovedScript,
      consumeApprovedScript,
    } as unknown as AiApprovalService
    const sandboxClient = {
      enabled: true,
      timeoutMs: 30_000,
      execute: sandboxExecute,
    } as unknown as import('./sandbox/sandbox.client').AiSandboxClient

    service = new AgentLoopService(
      taskRepo,
      {
        findOne: jest.fn(() => Promise.resolve(buildWorker())),
      } as unknown as Repository<AiWorkerEntity>,
      client,
      makeToolRegistry(),
      { run: (_worker: unknown, call: () => unknown) => call() } as unknown as AiBudgetService,
      skillServiceStub as unknown as AiSkillService,
      taskService,
      approvalService,
      sandboxClient,
      orchestratorStub as unknown as import('./ai-orchestrator.service').AiOrchestratorService,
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

  it('启用技能声明的随挂工具应注入上下文提示', async () => {
    chat.mockResolvedValue({
      content: '完成。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 5 },
    })
    skillServiceStub.getEnabledSkills.mockResolvedValue({
      instructions: ['【技能：跟单助手】\n说明书内容'],
      toolHints: ['技能「跟单助手」预计使用工具：query_orders、lookup_customers'],
    })
    await service.run(TASK_ID)
    const messages = chat.mock.calls[0][1]
    const systemMessage = messages.find(message => message.role === 'system')
    expect(systemMessage?.content).toContain('技能「跟单助手」预计使用工具：query_orders、lookup_customers')
    expect(systemMessage?.content).toContain('【技能：跟单助手】')
  })

  it('顶层编排任务领取后应分解为子任务树并挂起（不进入模型步进）', async () => {
    task.orchestration = true
    orchestratorStub.planAndSpawn.mockImplementation(() => {
      dbStatus = AI_TASK_STATUS.RUNNING
      return Promise.resolve(3)
    })
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.RUNNING)
    expect(orchestratorStub.planAndSpawn).toHaveBeenCalledWith(task, expect.objectContaining({ id: WORKER_ID }))
    expect(dbStatus).toBe(AI_TASK_STATUS.RUNNING)
    expect(chat).not.toHaveBeenCalled()
  })

  it('分解失败（0 个子任务）应回退普通直接执行', async () => {
    task.orchestration = true
    orchestratorStub.planAndSpawn.mockResolvedValue(0)
    chat.mockResolvedValue({
      content: null,
      toolCalls: [{ id: 'call-1', name: REPORT_TOOL_NAME, arguments: JSON.stringify({ summary: '直接执行完成' }) }],
      finishReason: 'tool_calls',
      usage: { promptTokens: 10, completionTokens: 5 },
    })
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('直接执行完成')
    expect(chat).toHaveBeenCalledTimes(1)
  })

  it('orchestrate 模式应聚合子任务结果收尾（无产出审批直接完成）', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    dbStatus = AI_TASK_STATUS.RUNNING
    orchestratorStub.summarize.mockResolvedValue('全部子任务完成：综合结论如下')
    orchestratorStub.loadChildOutcomes.mockResolvedValue([task])
    const { status } = await service.run(TASK_ID, { orchestrate: true })
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('全部子任务完成：综合结论如下')
    expect(orchestratorStub.summarize).toHaveBeenCalledWith(task, expect.objectContaining({ id: WORKER_ID }), [task])
    expect(chat).not.toHaveBeenCalled()
  })

  it('orchestrate 模式遇到非挂起态任务应跳过（Outbox 重放幂等）', async () => {
    task.status = AI_TASK_STATUS.COMPLETED
    const { status } = await service.run(TASK_ID, { orchestrate: true })
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(orchestratorStub.summarize).not.toHaveBeenCalled()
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
    dbStatus = AI_TASK_STATUS.RUNNING
    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.RUNNING)
    expect(chat).not.toHaveBeenCalled()
  })

  it('run_script 送审信号应以待审批状态正常收场而非失败', async () => {
    const scriptTool: AiTool = {
      spec: { name: 'run_script', description: '执行脚本', parameters: { type: 'object', properties: {} } },
      execute: () => Promise.reject(new ScriptPendingApprovalError()),
    }
    ;(service as unknown as { toolRegistry: AiToolRegistry }).toolRegistry = makeToolRegistry(scriptTool)
    chat.mockResolvedValue({
      content: null,
      toolCalls: [{ id: 'call-1', name: 'run_script', arguments: '{"script":"echo hi","language":"bash","purpose":"测试"}' }],
      finishReason: 'tool_calls',
      usage: { promptTokens: 10, completionTokens: 10 },
    })

    const { status } = await service.run(TASK_ID)
    expect(status).toBe(AI_TASK_STATUS.AWAITING_APPROVAL)
    expect(chat).toHaveBeenCalledTimes(1)
    expect(appendEvent.mock.calls.some(call => call[2] === 'system' && String(call[1].message).includes('脚本已送审'))).toBe(true)
  })

  it('恢复模式应由 loop 代执行已批准脚本并将结果注入上下文', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    dbStatus = AI_TASK_STATUS.RUNNING
    findLatestApprovedScript.mockImplementation(() => Promise.resolve({
      id: 'approval-77',
      actionSnapshot: { kind: 'code_execution', script: 'echo "total=42"', scriptHash: hash('echo "total=42"'), language: 'bash', purpose: '汇总订单金额' },
    } as never))
    chat.mockResolvedValue({
      content: '脚本统计完成：总计 42。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 20 },
    })

    const { status } = await service.run(TASK_ID, { resume: true })
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('脚本统计完成：总计 42。')
    // 已批准脚本由 loop 代执行并消费审批
    expect(sandboxExecute).toHaveBeenCalledWith({ script: 'echo "total=42"', language: 'bash', timeoutMs: 30_000 })
    expect(consumeApprovedScript).toHaveBeenCalledWith('approval-77')
    // 执行结果以 tool_result 留档并注入模型上下文
    expect(appendEvent.mock.calls.some(call => call[2] === 'tool_result' && String(call[1].result).includes('sandbox-ok'))).toBe(true)
    const firstCall = chat.mock.calls[0]
    const messages = firstCall?.[1] as { role: string, content: string }[]
    expect(messages.some(message => message.content.includes('已由系统在沙箱中执行完毕'))).toBe(true)
  })

  it.each(['关闭代码执行', '员工停用', '数据权限失效', '快照不匹配'])('脚本获批后%s会阻止恢复执行，不消费审批', async (reason) => {
    task.status = dbStatus = AI_TASK_STATUS.RUNNING
    findLatestApprovedScript.mockResolvedValue({
      id: 'approval',
      actionSnapshot: { script: 'echo hi', scriptHash: reason === '快照不匹配' ? 'invalid' : hash('echo hi'), language: 'bash' },
    } as never)
    const registry = new AiToolRegistry(
      {} as never, {} as never, {} as never, {} as never,
      { executionAccess: () => {
        if (reason === '员工停用')
          throw new Error('员工停用')
        return { worker: buildWorker({ enableCodeExec: reason !== '关闭代码执行' }), codes: new Set() }
      } } as never,
      { getScopeContext: () => ({ hasValidScope: reason !== '数据权限失效' }) } as never,
      {} as never, { enabled: true } as never, {} as never,
    )
    Object.assign(service, { toolRegistry: registry })
    await expect(service.run(TASK_ID, { resume: true })).rejects.toThrow(/授权已失效|员工停用|数据权限已失效|审批快照无效/)
    expect(sandboxExecute).not.toHaveBeenCalled()
    expect(consumeApprovedScript).not.toHaveBeenCalled()
  })

  it('恢复模式无待执行脚本时不调沙箱直接重入推理', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    dbStatus = AI_TASK_STATUS.RUNNING
    chat.mockResolvedValue({
      content: '已重新核查并完成。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 20 },
    })

    const { status } = await service.run(TASK_ID, { resume: true })
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(sandboxExecute).not.toHaveBeenCalled()
  })

  it('恢复模式遇沙箱不可用应保留审批并告知模型改道', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    dbStatus = AI_TASK_STATUS.RUNNING
    findLatestApprovedScript.mockImplementation(() => Promise.resolve({
      id: 'approval-78',
      actionSnapshot: { kind: 'code_execution', script: 'echo hi', scriptHash: hash('echo hi'), language: 'bash', purpose: '测试' },
    } as never))
    sandboxExecute.mockImplementation(() => Promise.reject(new Error('down')))
    chat.mockResolvedValue({
      content: '沙箱不可用，已按站内数据完成结论。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 20 },
    })

    const { status } = await service.run(TASK_ID, { resume: true })
    expect(status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(consumeApprovedScript).not.toHaveBeenCalled()
    const firstCall = chat.mock.calls[0]
    const messages = firstCall?.[1] as { role: string, content: string }[]
    expect(messages.some(message => message.content.includes('沙箱暂不可用'))).toBe(true)
  })

  it('恢复模式遇非 RUNNING 任务应跳过（决议竞争保护）', async () => {
    task.status = AI_TASK_STATUS.CANCELLED
    dbStatus = AI_TASK_STATUS.CANCELLED
    const { status } = await service.run(TASK_ID, { resume: true })
    expect(status).toBe(AI_TASK_STATUS.CANCELLED)
    expect(chat).not.toHaveBeenCalled()
  })
})
