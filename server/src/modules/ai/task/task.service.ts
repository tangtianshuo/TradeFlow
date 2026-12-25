/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务服务：派单（同事务 Outbox 入队）、分页、详情（事件流回放）、撤单与状态机校验
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { EntityManager, Repository } from 'typeorm'
import { In } from 'typeorm'
import { DataSource } from 'typeorm'

import { advancePlan, publishTaskState } from './task-progress'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import {
  AI_APPROVAL_STATUS,
  AI_OUTBOX_TASKS,
  AI_TASK_EVENT_TYPE,
  AI_TASK_RUN_KEY_PREFIX,
  AI_TASK_STATUS,
  AI_TASK_TRANSITIONS,
  AI_TASK_TRIGGER,
} from '../ai.constants'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEventEntity } from '../entities/ai-task-event.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { getToolLabel } from '../executor/ai-card-extractor'
import { notifyStream } from '../stream/ai-stream.service'
import { AiWorkerService } from '../worker/worker.service'
import type { TaskCreateDto, TaskDetailVo, TaskPageDto, TaskVo } from './dto/task.dto'

@Injectable()
export class AiTaskService {
  constructor(
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    @InjectRepository(AiTaskEventEntity)
    private readonly eventRepository: Repository<AiTaskEventEntity>,
    @InjectRepository(AiApprovalEntity)
    private readonly approvalRepository: Repository<AiApprovalEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    private readonly outboxService: OutboxService,
    private readonly dataSource: DataSource,
    private readonly workers: AiWorkerService,
  ) {}

  /** 分页查询任务 */
  async getPage(dto: TaskPageDto, ownerUserId: string): Promise<PageResult<TaskVo>> {
    const qb = this.taskRepository
      .createQueryBuilder('task')
      .innerJoin(AiWorkerEntity, 'worker', 'worker.id = task.workerId AND worker.ownerUserId = :ownerUserId', { ownerUserId })
      .orderBy('task.createTime', 'DESC')

    if (dto.workerId)
      qb.andWhere('task.workerId = :workerId', { workerId: dto.workerId })
    if (dto.status !== undefined)
      qb.andWhere('task.status = :status', { status: dto.status })
    if (dto.triggerType !== undefined)
      qb.andWhere('task.triggerType = :triggerType', { triggerType: dto.triggerType })

    const keyword = dto.keyword?.trim()
    if (keyword)
      qb.andWhere('(task.title ILIKE :kw OR task.goal ILIKE :kw)', { kw: `%${keyword}%` })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()
    const workerNames = await this.loadWorkerNames(list.map(item => item.workerId))

    return {
      list: list.map(item => this.toVo(item, workerNames.get(item.workerId) ?? '')),
      total,
    }
  }

  /** 任务详情（事件流 + 审批单，回放数据源） */
  async getDetail(id: string, ownerUserId: string): Promise<TaskDetailVo> {
    const task = await this.getExistsTask(id)
    await this.assertOwner(task.workerId, ownerUserId)
    const [events, approvals, children] = await Promise.all([
      this.eventRepository.find({ where: { taskId: task.id }, order: { seq: 'ASC' } }),
      this.approvalRepository.find({ where: { taskId: task.id }, order: { createTime: 'DESC' } }),
      task.orchestration
        ? this.taskRepository.find({ where: { parentTaskId: task.id }, order: { planOrder: 'ASC' } })
        : Promise.resolve([]),
    ])
    const workerNames = await this.loadWorkerNames([task.workerId])
    return {
      ...this.toVo(task, workerNames.get(task.workerId) ?? ''),
      events: events.map(event => ({
        id: event.id,
        seq: event.seq,
        eventType: event.eventType,
        payload: event.payload,
        createTime: event.createTime,
      })),
      approvals: approvals.map(approval => ({
        id: approval.id,
        actionSnapshot: approval.actionSnapshot,
        screenshotRef: approval.screenshotRef,
        status: approval.status,
        approverId: approval.approverId,
        decidedAt: approval.decidedAt,
        comment: approval.comment,
        createTime: approval.createTime,
      })),
      children: children.map(child => ({
        id: child.id,
        title: child.title,
        planOrder: child.planOrder ?? 0,
        status: child.status,
        resultSummary: child.resultSummary,
      })),
    }
  }

  /** 派单：任务落库 + Outbox 入队同事务（幂等键防重） */
  async create(dto: TaskCreateDto, ownerUserId: string): Promise<string> {
    const worker = await this.workerRepository.findOne({ where: { id: dto.workerId } })
    if (!worker) {
      throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })
    }
    if (!worker.status) {
      throw businessError(AiErrorCode.WORKER_DISABLED.message, { code: AiErrorCode.WORKER_DISABLED })
    }

    await this.assertOwner(worker.id, ownerUserId)
    await this.workers.executionAccess(worker.id)
    return this.dataSource.transaction(async (manager) => {
      const taskRepo = manager.getRepository(AiTaskEntity)
      const task = await taskRepo.save(
        taskRepo.create({
          workerId: worker.id,
          title: dto.title.trim(),
          goal: dto.goal.trim(),
          status: AI_TASK_STATUS.DRAFT,
          triggerType: AI_TASK_TRIGGER.MANUAL,
          bizRef: dto.bizRef?.trim() ?? null,
          requireApproval: dto.requireApproval ?? false,
          // 编排开关：员工开启后派单默认走分解 → 子任务 → 汇总链（子阶段 C）
          orchestration: worker.enableTaskOrchestration,
          // 计数字段显式初始化（不依赖 DB 默认回读，执行器与预算口径直接可用）
          tokenInput: 0,
          tokenOutput: 0,
          stepCount: 0,
        }),
      )
      await this.outboxService.enqueue(
        {
          taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
          idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${task.id}:run`,
          connectionKey: `ai-worker:${task.workerId}`,
          payload: { taskId: task.id, action: 'run' },
        },
        manager,
      )
      return task.id
    })
  }

  /** 撤单：仅草稿与待审批状态可撤；编排父任务同事务级联取消全部草稿子任务（执行中的子任务自然终态，唤醒链父状态校验兜底） */
  async cancel(id: string, ownerUserId: string): Promise<void> {
    await this.withLockedTask(id, async (task, manager) => {
      await this.assertOwner(task.workerId, ownerUserId)
      this.assertTransition(task.status, AI_TASK_STATUS.CANCELLED)
      task.status = AI_TASK_STATUS.CANCELLED
      task.finishedAt = new Date()
      await manager.getRepository(AiTaskEntity).save(task)
      await manager.getRepository(AiApprovalEntity).update({ taskId: task.id, status: AI_APPROVAL_STATUS.PENDING },
        { status: AI_APPROVAL_STATUS.CANCELLED, decidedAt: task.finishedAt })
      await this.appendEvent(task.id, { message: '任务已撤单' }, 'system', manager)
      await this.recordState(task, manager)

      const childRepo = manager.getRepository(AiTaskEntity)
      const drafts = await childRepo.find({ where: { parentTaskId: task.id, status: AI_TASK_STATUS.DRAFT } })
      for (const child of drafts) {
        child.status = AI_TASK_STATUS.CANCELLED
        child.finishedAt = task.finishedAt
        await childRepo.save(child)
        await this.appendEvent(child.id, { message: '父任务已撤单，子任务级联取消' }, 'system', manager)
      }
    })
  }

  withLockedTask<T>(id: string, run: (task: AiTaskEntity, manager: EntityManager) => Promise<T>) {
    return this.dataSource.transaction(async manager => run(await this.getExistsTask(id, manager), manager))
  }

  async failInterrupted(id: string, message: string) {
    return this.withLockedTask(id, async (task, manager) => {
      if (task.status !== AI_TASK_STATUS.RUNNING && task.status !== AI_TASK_STATUS.PLANNING)
        return false
      task.status = AI_TASK_STATUS.FAILED
      task.lastError = message
      task.finishedAt = new Date()
      await manager.getRepository(AiTaskEntity).save(task)
      await this.appendEvent(id, { message }, 'error', manager)
      await this.recordState(task, manager)
      return true
    })
  }

  async recordState(task: AiTaskEntity, manager: EntityManager, approval?: AiApprovalEntity) {
    await advancePlan(manager, this.outboxService, task)
    await publishTaskState(manager, task, approval)
  }

  async complete(id: string, summary: string) {
    await this.withLockedTask(id, async (task, manager) => {
      if (task.status !== AI_TASK_STATUS.RUNNING)
        throw businessError(AiErrorCode.TASK_STATUS_INVALID.message, { code: AiErrorCode.TASK_STATUS_INVALID })
      task.status = AI_TASK_STATUS.COMPLETED
      task.resultSummary = summary
      task.finishedAt = new Date()
      await manager.getRepository(AiTaskEntity).save(task)
      await this.recordState(task, manager)
    })
  }

  async assertOwner(workerId: string, ownerUserId: string): Promise<void> {
    const worker = await this.workerRepository.findOne({ where: { id: workerId } })
    if (!ownerUserId || worker?.ownerUserId !== ownerUserId)
      throw businessError('仅员工主人可操作此任务', { status: 403 })
  }

  /** 校验并执行状态迁移（非法迁移抛错） */
  assertTransition(from: number, to: number): void {
    const allowed = AI_TASK_TRANSITIONS[from] ?? []
    if (!allowed.includes(to)) {
      throw businessError(AiErrorCode.TASK_STATUS_INVALID.message, { code: AiErrorCode.TASK_STATUS_INVALID })
    }
  }

  /** 追加会话事件（序号任务内递增） */
  async appendEvent(
    taskId: string,
    payload: Record<string, unknown>,
    eventType: 'text' | 'tool_call' | 'tool_result' | 'approval' | 'error' | 'system',
    manager?: EntityManager,
  ): Promise<void> {
    const typeCodes = {
      text: AI_TASK_EVENT_TYPE.TEXT,
      tool_call: AI_TASK_EVENT_TYPE.TOOL_CALL,
      tool_result: AI_TASK_EVENT_TYPE.TOOL_RESULT,
      approval: AI_TASK_EVENT_TYPE.APPROVAL,
      error: AI_TASK_EVENT_TYPE.ERROR,
      system: AI_TASK_EVENT_TYPE.SYSTEM,
    } as const
    const events = manager?.getRepository(AiTaskEventEntity) ?? this.eventRepository
    const seqRow = await events
      .createQueryBuilder('event')
      .select('COALESCE(MAX(event.seq), 0)', 'max')
      .where('event.taskId = :taskId', { taskId })
      .getRawOne<{ max?: string | number }>()
    const seq = Number(seqRow?.max ?? 0) + 1
    await events.save(
      events.create({ taskId, seq, eventType: typeCodes[eventType], payload }),
    )
    if (eventType === 'tool_call' || eventType === 'system') {
      await this.publishProgressSafely(taskId, payload, eventType, manager).catch(() => undefined)
    }
  }

  /** 尽力推送实时步骤进度（不影响主任务事务与既有测试） */
  private async publishProgressSafely(
    taskId: string,
    payload: Record<string, unknown>,
    eventType: 'tool_call' | 'system',
    manager?: EntityManager,
  ): Promise<void> {
    const em = manager ?? this.dataSource.manager
    if (typeof em?.query !== 'function')
      return
    const taskRepo = manager?.getRepository(AiTaskEntity) ?? this.taskRepository
    const task = await taskRepo.findOne({ where: { id: taskId } })
    if (!task)
      return
    const workerRepo = manager?.getRepository(AiWorkerEntity) ?? this.workerRepository
    const worker = await workerRepo.findOne({ where: { id: task.workerId } })
    if (!worker?.ownerUserId)
      return

    const tool = typeof payload.tool === 'string' ? payload.tool : undefined
    const rawMsg = typeof payload.message === 'string' ? payload.message.trim() : ''
    const summary = eventType === 'tool_call' && tool
      ? `正在执行：${getToolLabel(tool)}`
      : (rawMsg.length > 0 ? rawMsg.slice(0, 120) : `${worker.name} · ${task.title}`)

    await notifyStream(em, worker.ownerUserId, {
      type: 'task.progress',
      taskId,
      conversationId: task.conversationId ?? undefined,
      status: task.status,
      stepCount: task.stepCount,
      tool,
      summary,
    })
  }

  /** 按主键查任务：不存在（含已软删）抛错 */
  async getExistsTask(id: string, manager?: EntityManager): Promise<AiTaskEntity> {
    const tasks = manager?.getRepository(AiTaskEntity) ?? this.taskRepository
    const task = await tasks.findOne({ where: { id }, lock: manager ? { mode: 'pessimistic_write' } : undefined })
    if (!task) {
      throw businessError(AiErrorCode.TASK_NOT_EXISTS.message, { code: AiErrorCode.TASK_NOT_EXISTS })
    }
    return task
  }

  /** 批量取员工名称（列表展示） */
  private async loadWorkerNames(workerIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(workerIds)]
    if (unique.length === 0)
      return new Map()
    const workers = await this.workerRepository.find({ where: { id: In(unique) } })
    return new Map(workers.map(worker => [worker.id, worker.name]))
  }

  /** 白名单出参映射 */
  private toVo(task: AiTaskEntity, workerName: string): TaskVo {
    return {
      id: task.id,
      workerId: task.workerId,
      workerName,
      title: task.title,
      goal: task.goal,
      status: task.status,
      triggerType: task.triggerType,
      bizRef: task.bizRef,
      requireApproval: task.requireApproval,
      orchestration: task.orchestration,
      parentTaskId: task.parentTaskId,
      planOrder: task.planOrder,
      resultSummary: task.resultSummary,
      tokenInput: task.tokenInput,
      tokenOutput: task.tokenOutput,
      stepCount: task.stepCount,
      finishedAt: task.finishedAt,
      lastError: task.lastError,
      createTime: task.createTime,
      updateTime: task.updateTime,
    }
  }
}
