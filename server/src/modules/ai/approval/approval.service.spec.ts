import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { AiApprovalService } from './approval.service'
import { AI_APPROVAL_KIND_CODE_EXEC, AI_APPROVAL_STATUS, AI_TASK_STATUS } from '../ai.constants'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { AiTaskService } from '../task/task.service'

const TASK_ID = '00000000-0000-4000-8000-000000003031'
const WORKER_ID = '00000000-0000-4000-8000-000000003032'
const APPROVAL_ID = '00000000-0000-4000-8000-000000003033'
const OPERATOR_ID = '00000000-0000-4000-8000-000000003034'
const SCRIPT_HASH = 'a'.repeat(64)

function buildTask(overrides: Partial<AiTaskEntity> = {}): AiTaskEntity {
  const task = new AiTaskEntity()
  task.id = TASK_ID
  task.workerId = WORKER_ID
  task.title = '起草询盘回复'
  task.goal = 'goal'
  task.status = AI_TASK_STATUS.AWAITING_APPROVAL
  task.triggerType = 0
  task.requireApproval = true
  task.resultSummary = null
  task.tokenInput = 0
  task.tokenOutput = 0
  task.stepCount = 1
  task.finishedAt = null
  task.lastError = null
  Object.assign(task, overrides)
  return task
}

function buildApproval(overrides: Partial<AiApprovalEntity> = {}): AiApprovalEntity {
  const approval = new AiApprovalEntity()
  approval.id = APPROVAL_ID
  approval.taskId = TASK_ID
  approval.workerId = WORKER_ID
  approval.actionSnapshot = { kind: 'task_report', resultSummary: 'AI 起草的回复全文' }
  approval.screenshotRef = null
  approval.status = AI_APPROVAL_STATUS.PENDING
  approval.approverId = null
  approval.decidedAt = null
  approval.comment = null
  Object.assign(approval, overrides)
  return approval
}

describe('AiApprovalService（审批决议与任务收尾）', () => {
  let service: AiApprovalService
  let approval: AiApprovalEntity
  let task: AiTaskEntity
  let taskService: { assertOwner: jest.Mock, getExistsTask: jest.Mock, appendEvent: jest.Mock }
  let outboxEnqueue: jest.Mock

  beforeEach(() => {
    approval = buildApproval({ createTime: new Date() })
    task = buildTask()
    taskService = {
      assertOwner: jest.fn(),
      getExistsTask: jest.fn(() => Promise.resolve(task)),
      appendEvent: jest.fn(() => Promise.resolve(undefined)),
    }
    outboxEnqueue = jest.fn(() => Promise.resolve({ enqueued: true }))

    const approvalRepo = {
      findOne: jest.fn((criteria: { where: { id: string } }) => Promise.resolve(approval.id === criteria.where.id ? approval : null)),
      find: jest.fn((criteria: { where?: { status?: number } }) =>
        Promise.resolve(!criteria.where?.status || approval.status === criteria.where.status ? [approval] : [])),
      save: jest.fn((entity: AiApprovalEntity) => Promise.resolve(entity)),
    } as unknown as Repository<AiApprovalEntity>
    const taskRepo = {
      find: jest.fn(() => Promise.resolve([task])),
      save: jest.fn((entity: AiTaskEntity) => Promise.resolve(entity)),
    } as unknown as Repository<AiTaskEntity>
    const workerRepo = {
      find: jest.fn(() => Promise.resolve([{ id: WORKER_ID, name: '询盘分诊员' }])),
    } as unknown as Repository<AiWorkerEntity>

    Object.assign(taskService, { recordState: jest.fn(), withLockedTask: (_id: string, run: (task: AiTaskEntity, manager: unknown) => unknown) => run(task, {
      getRepository: (entity: unknown) => entity === AiTaskEntity ? taskRepo : approvalRepo,
    }) })
    service = new AiApprovalService(
      approvalRepo,
      taskRepo,
      workerRepo,
      taskService as unknown as AiTaskService,
      {} as never,
      { enqueue: outboxEnqueue } as never,
    )
  })

  it('批准应将任务置为完成并采纳快照产出', async () => {
    await service.handle(APPROVAL_ID, { action: 'approve' }, OPERATOR_ID)
    expect(approval.status).toBe(AI_APPROVAL_STATUS.APPROVED)
    expect(approval.approverId).toBe(OPERATOR_ID)
    expect(task.status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(task.resultSummary).toBe('AI 起草的回复全文')
    expect(task.finishedAt).not.toBeNull()
    expect(outboxEnqueue).not.toHaveBeenCalled()
  })

  it('拒绝应将任务置为取消', async () => {
    await service.handle(APPROVAL_ID, { action: 'reject', comment: '不合适' }, OPERATOR_ID)
    expect(approval.status).toBe(AI_APPROVAL_STATUS.REJECTED)
    expect(task.status).toBe(AI_TASK_STATUS.CANCELLED)
  })

  it('已决议的审批单不可重复决议', async () => {
    approval.status = AI_APPROVAL_STATUS.APPROVED
    await expect(service.handle(APPROVAL_ID, { action: 'approve' }, OPERATOR_ID)).rejects.toMatchObject({
      code: AiErrorCode.APPROVAL_STATUS_INVALID.code,
    })
  })

  it('任务不在待审批状态时应拒绝决议', async () => {
    task.status = AI_TASK_STATUS.RUNNING
    await expect(service.handle(APPROVAL_ID, { action: 'approve' }, OPERATOR_ID)).rejects.toMatchObject({
      code: AiErrorCode.TASK_STATUS_INVALID.code,
    })
  })

  it('脚本审批批准应将任务转回执行中并入队恢复派发', async () => {
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, script: 'echo hi', scriptHash: SCRIPT_HASH, language: 'bash', purpose: '测试' }
    await service.handle(APPROVAL_ID, { action: 'approve' }, OPERATOR_ID)
    expect(approval.status).toBe(AI_APPROVAL_STATUS.APPROVED)
    expect(task.status).toBe(AI_TASK_STATUS.RUNNING)
    expect(task.finishedAt).toBeNull()
    expect(outboxEnqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: expect.stringContaining(`${TASK_ID}:resume:${APPROVAL_ID}`),
        payload: { taskId: TASK_ID, action: 'resume' },
      }),
      expect.anything(),
    )
  })

  it('脚本审批拒绝应取消任务且不入队恢复', async () => {
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, script: 'echo hi', scriptHash: SCRIPT_HASH, language: 'bash', purpose: '测试' }
    await service.handle(APPROVAL_ID, { action: 'reject' }, OPERATOR_ID)
    expect(task.status).toBe(AI_TASK_STATUS.CANCELLED)
    expect(outboxEnqueue).not.toHaveBeenCalled()
  })

  it('脚本审批的批准不采纳产出快照摘要', async () => {
    approval.actionSnapshot = {
      kind: AI_APPROVAL_KIND_CODE_EXEC, script: 'echo hi', scriptHash: SCRIPT_HASH, language: 'bash',
      purpose: '测试', resultSummary: '脚本不应产出摘要',
    }
    await service.handle(APPROVAL_ID, { action: 'approve' }, OPERATOR_ID)
    expect(task.resultSummary).toBeNull()
  })

  it('findApprovedScript 仅命中同任务已批准且未消费的同哈希脚本审批', async () => {
    approval.status = AI_APPROVAL_STATUS.APPROVED
    approval.decidedAt = new Date()
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, scriptHash: SCRIPT_HASH, language: 'bash', consumedAt: null }
    expect(await service.findApprovedScript(TASK_ID, SCRIPT_HASH, 'bash')).toBe(approval)
    expect(await service.findApprovedScript(TASK_ID, SCRIPT_HASH, 'node')).toBeNull()
    // 哈希不匹配不命中
    expect(await service.findApprovedScript(TASK_ID, 'b'.repeat(64), 'bash')).toBeNull()
    // 已消费不命中
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, scriptHash: SCRIPT_HASH, language: 'bash', consumedAt: new Date().toISOString() }
    expect(await service.findApprovedScript(TASK_ID, SCRIPT_HASH, 'bash')).toBeNull()
    // 未批准不命中
    approval.status = AI_APPROVAL_STATUS.PENDING
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, scriptHash: SCRIPT_HASH }
    expect(await service.findApprovedScript(TASK_ID, SCRIPT_HASH, 'bash')).toBeNull()
  })

  it('consumeApprovedScript 首次消费成功，重复消费返回 false', async () => {
    approval.status = AI_APPROVAL_STATUS.APPROVED
    approval.decidedAt = new Date()
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, scriptHash: SCRIPT_HASH }
    expect(await service.consumeApprovedScript(APPROVAL_ID)).toBe(true)
    expect(approval.actionSnapshot.consumedAt).toBeTruthy()
    // 二次消费（快照已带 consumedAt）应拒绝
    expect(await service.consumeApprovedScript(APPROVAL_ID)).toBe(false)
    // 待审状态不可消费
    approval.status = AI_APPROVAL_STATUS.PENDING
    approval.actionSnapshot = { kind: AI_APPROVAL_KIND_CODE_EXEC, scriptHash: SCRIPT_HASH }
    expect(await service.consumeApprovedScript(APPROVAL_ID)).toBe(false)
  })
})
