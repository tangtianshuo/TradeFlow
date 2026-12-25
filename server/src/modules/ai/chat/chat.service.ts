/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话服务：单聊/群聊创建、会话与消息分页、同步发送、SSE 流式推理（含多模态附件与类型卡片）及会话内直派后台任务
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Response } from 'express'
import { DataSource, In, JsonContains } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import {
  AI_CONVERSATION_TYPE,
  AI_MEMBER_TYPE,
  AI_MESSAGE_CONTENT_TYPE,
  AI_MESSAGE_SENDER,
  AI_OUTBOX_TASKS,
  AI_TASK_RUN_KEY_PREFIX,
  AI_TASK_STATUS,
  AI_TASK_TRIGGER,
} from '../ai.constants'
import { AiAttachmentService, toPersistedAttachmentMeta } from '../attachment/ai-attachment.service'
import type { ResolvedAiAttachment } from '../attachment/ai-attachment.service'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiConversationMemberEntity } from '../entities/ai-conversation-member.entity'
import { AiConversationEntity } from '../entities/ai-conversation.entity'
import { AiMessageEntity } from '../entities/ai-message.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { buildAttachmentCard } from '../executor/ai-card-extractor'
import { LightChatService } from '../executor/light-chat.service'
import type { LightChatHistoryItem } from '../executor/light-chat.service'
import { RouterAgentService } from '../executor/router-agent.service'
import { AiWorkerService } from '../worker/worker.service'
import type {
  ConversationCreateDto,
  ConversationDispatchTaskDto,
  ConversationPageDto,
  ConversationVo,
  MessageSendDto,
} from './dto/chat.dto'
import { writeMessage } from './write-message'

const DISPATCH_TASK_GOAL_MAX_CHARS = 16_000

const TASK_STATUS_LABELS: Record<number, string> = {
  [AI_TASK_STATUS.DRAFT]: '待领取',
  [AI_TASK_STATUS.PLANNING]: '规划中',
  [AI_TASK_STATUS.RUNNING]: '执行中',
  [AI_TASK_STATUS.AWAITING_APPROVAL]: '待审批',
  [AI_TASK_STATUS.COMPLETED]: '已完成',
  [AI_TASK_STATUS.FAILED]: '已失败',
  [AI_TASK_STATUS.CANCELLED]: '已取消',
}

function appendAttachmentsToGoal(rawGoal: string, attachments: ResolvedAiAttachment[]): string {
  if (attachments.length === 0)
    return rawGoal
  const blocks = attachments.map(att =>
    `【文件：${att.meta.fileName}（${att.meta.summary}）】\n${att.extractedText}`,
  )
  const merged = `${rawGoal}\n\n--- 随附文件解析数据 ---\n${blocks.join('\n\n')}`
  return merged.length > DISPATCH_TASK_GOAL_MAX_CHARS
    ? `${merged.slice(0, DISPATCH_TASK_GOAL_MAX_CHARS - 20)}\n...(已达上下文上限)`
    : merged
}

@Injectable()
export class AiChatService {
  constructor(
    @InjectRepository(AiConversationEntity)
    private readonly conversationRepository: Repository<AiConversationEntity>,
    @InjectRepository(AiConversationMemberEntity)
    private readonly memberRepository: Repository<AiConversationMemberEntity>,
    @InjectRepository(AiMessageEntity)
    private readonly messageRepository: Repository<AiMessageEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    private readonly outboxService: OutboxService,
    private readonly routerAgentService: RouterAgentService,
    private readonly lightChatService: LightChatService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly attachmentService?: AiAttachmentService,
    @Optional()
    private readonly workerService?: AiWorkerService,
  ) {}

  /** 单聊会话创建（同一 user + worker 幂等复用既有会话） */
  async createSingle(dto: ConversationCreateDto, operatorId: string): Promise<ConversationVo> {
    const worker = await this.workerRepository.findOne({ where: { id: dto.workerId } })
    if (!worker?.status || worker.ownerUserId !== operatorId) {
      throw businessError(AiErrorCode.CONVERSATION_WORKER_INVALID.message, { code: AiErrorCode.CONVERSATION_WORKER_INVALID })
    }

    const existing = await this.findSingleConversation(operatorId, worker.id)
    if (existing)
      return this.toVo(existing, worker)

    const conversation = await this.dataSource.transaction(async (manager) => {
      const created = await manager.getRepository(AiConversationEntity).save(
        manager.getRepository(AiConversationEntity).create({
          type: AI_CONVERSATION_TYPE.SINGLE,
          title: worker.name,
          ownerUserId: operatorId,
        }),
      )
      const memberRepo = manager.getRepository(AiConversationMemberEntity)
      await memberRepo.insert([
        { conversationId: created.id, memberType: AI_MEMBER_TYPE.USER, memberId: operatorId },
        { conversationId: created.id, memberType: AI_MEMBER_TYPE.WORKER, memberId: worker.id },
      ])
      return created
    })
    return this.toVo(conversation, worker)
  }

  /** 群聊会话创建（N ≥ 2 名启用员工；成员全部归属当前操作者） */
  async createGroup(title: string, workerIds: string[], operatorId: string): Promise<ConversationVo> {
    const uniqueIds = [...new Set(workerIds)]
    if (uniqueIds.length < 2) {
      throw businessError(AiErrorCode.CONVERSATION_GROUP_MIN_MEMBERS.message, { code: AiErrorCode.CONVERSATION_GROUP_MIN_MEMBERS })
    }
    const workers = await this.workerRepository.find({ where: { id: In(uniqueIds) } })
    if (workers.length !== uniqueIds.length || workers.some(worker => !worker.status || worker.ownerUserId !== operatorId)) {
      throw businessError(AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID.message, { code: AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID })
    }

    const conversation = await this.dataSource.transaction(async (manager) => {
      const created = await manager.getRepository(AiConversationEntity).save(
        manager.getRepository(AiConversationEntity).create({
          type: AI_CONVERSATION_TYPE.GROUP,
          title: title.trim().slice(0, 120) || `群聊（${workers.length} 名员工）`,
          ownerUserId: operatorId,
        }),
      )
      const memberRepo = manager.getRepository(AiConversationMemberEntity)
      await memberRepo.insert([
        { conversationId: created.id, memberType: AI_MEMBER_TYPE.USER, memberId: operatorId },
        ...workers.map(worker => ({ conversationId: created.id, memberType: AI_MEMBER_TYPE.WORKER, memberId: worker.id })),
      ])
      return created
    })
    return this.toVo(conversation, null)
  }

  /** 我的会话分页（最近消息时间倒序，无消息按创建时间兜底） */
  async getPage(dto: ConversationPageDto, operatorId: string): Promise<PageResult<ConversationVo>> {
    const qb = this.conversationRepository
      .createQueryBuilder('conversation')
      .where('conversation.ownerUserId = :ownerUserId', { ownerUserId: operatorId })
      .orderBy('COALESCE(conversation.lastMessageAt, conversation.createTime)', 'DESC')

    const keyword = dto.keyword?.trim()
    if (keyword)
      qb.andWhere('conversation.title ILIKE :kw', { kw: `%${keyword}%` })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()
    const workerMap = await this.loadWorkerMembers(list.map(item => item.id))

    return {
      list: list.map(item => this.toVo(item, workerMap.get(item.id) ?? null)),
      total,
    }
  }

  /** 会话消息分页（seq 倒序——IM 惯例：拉最近页，前端倒序渲染） */
  async getMessages(conversationId: string, operatorId: string, pageNo: number, pageSize: number): Promise<PageResult<Record<string, unknown>>> {
    const conversation = await this.getOwnedConversation(conversationId, operatorId)
    const [list, total] = await this.messageRepository.findAndCount({
      where: { conversationId: conversation.id },
      order: { seq: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    })
    const approvalIds = list.flatMap(row => typeof row.content.approvalId === 'string' ? [row.content.approvalId] : [])
    if (approvalIds.length) {
      const approvals = await this.dataSource.getRepository(AiApprovalEntity).find({
        where: { id: In(approvalIds) }, select: { id: true, status: true },
      })
      const states = new Map(approvals.map(row => [row.id, row.status]))
      for (const row of list) {
        if (typeof row.content.approvalId === 'string')
          row.content.approvalStatus = states.get(row.content.approvalId) ?? -1
      }
    }

    const taskCardRows = list.filter(
      row => row.contentType === AI_MESSAGE_CONTENT_TYPE.TASK_CARD && typeof row.taskRef === 'string',
    )
    if (taskCardRows.length > 0 && typeof this.dataSource.getRepository === 'function') {
      try {
        const taskIds = [...new Set(taskCardRows.map(row => row.taskRef!))]
        const tasks = await this.dataSource.getRepository(AiTaskEntity).find({
          where: { id: In(taskIds) },
        })
        const taskMap = new Map(tasks.map(t => [t.id, t]))
        for (const row of taskCardRows) {
          const liveTask = row.taskRef ? taskMap.get(row.taskRef) : undefined
          if (liveTask) {
            row.content.statusCode = liveTask.status
            row.content.status = TASK_STATUS_LABELS[liveTask.status] ?? String(liveTask.status)
            row.content.stepCount = liveTask.stepCount
            if (liveTask.resultSummary)
              row.content.resultSummary = liveTask.resultSummary
            if (liveTask.lastError)
              row.content.lastError = liveTask.lastError
          }
        }
      }
      catch {
        // 兼容轻量测试桩未注册 AiTaskEntity 仓储
      }
    }

    return { list: list.map(message => this.toMessageVo(message)), total }
  }

  /** 发送用户消息：落库 → 轻对话直答（同步等待）→ worker 回复回贴 */
  async sendMessage(conversationId: string, dto: MessageSendDto, operatorId: string): Promise<{ userMessage: Record<string, unknown>, reply: Record<string, unknown> | null }> {
    const conversation = await this.getOwnedConversation(conversationId, operatorId)
    const attachments = this.resolveAttachments(dto.attachmentIds, operatorId)

    if (conversation.type === AI_CONVERSATION_TYPE.GROUP)
      return this.sendGroupMessage(conversation, dto, operatorId, attachments)

    const worker = await this.loadSingleWorker(conversation.id)
    if (!worker?.status || worker.ownerUserId !== operatorId)
      throw businessError(AiErrorCode.CONVERSATION_WORKER_INVALID.message, { code: AiErrorCode.CONVERSATION_WORKER_INVALID })

    const userContent = this.buildUserMessageContent(dto.content, dto.clientMessageId, attachments)
    const { message: userMessage, duplicate } = await this.dataSource.transaction(manager => writeMessage(manager, conversation.id, {
      senderType: AI_MESSAGE_SENDER.USER,
      senderId: operatorId,
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
      content: userContent,
    }))
    if (duplicate)
      return { userMessage: this.toMessageVo(userMessage), reply: null }

    let reply: Record<string, unknown> | null = null
    try {
      if (attachments.length > 0 && typeof this.lightChatService.replyStream === 'function') {
        const history = await this.loadRecentSingleHistory(conversation.id, userMessage.id)
        const res = await this.lightChatService.replyStream(worker, {
          userText: dto.content,
          history,
          attachments,
        })
        reply = this.toMessageVo(await this.appendMessage(conversation, {
          senderType: AI_MESSAGE_SENDER.WORKER,
          senderId: worker.id,
          contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
          content: {
            text: res.text,
            ...(res.reasoning ? { reasoning: res.reasoning } : {}),
            ...(res.steps.length > 0 ? { steps: res.steps } : {}),
            ...(res.cards.length > 0 ? { cards: res.cards } : {}),
          },
        }, { tokenInput: res.tokenInput, tokenOutput: res.tokenOutput }))
      }
      else {
        const { text, tokenInput, tokenOutput } = await this.lightChatService.reply(worker, dto.content)
        reply = this.toMessageVo(await this.appendMessage(conversation, {
          senderType: AI_MESSAGE_SENDER.WORKER,
          senderId: worker.id,
          contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
          content: { text },
        }, { tokenInput, tokenOutput }))
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      reply = this.toMessageVo(await this.appendMessage(conversation, {
        senderType: AI_MESSAGE_SENDER.SYSTEM,
        senderId: null,
        contentType: AI_MESSAGE_CONTENT_TYPE.NOTICE,
        content: { text: `员工回复失败：${message}` },
      }))
    }

    return { userMessage: this.toMessageVo(userMessage), reply }
  }

  /**
   * 请求级 SSE 流式对话：
   * 先完成会话鉴权、附件校验与用户消息落库，随即打开 text/event-stream，
   * 实时推送 user_message / reasoning_delta / tool_start / tool_end / text_delta / done（异常推送 error 并落系统提示消息）。
   */
  async streamMessage(
    conversationId: string,
    dto: MessageSendDto,
    operatorId: string,
    res: Response,
  ): Promise<void> {
    const conversation = await this.getOwnedConversation(conversationId, operatorId)
    const attachments = this.resolveAttachments(dto.attachmentIds, operatorId)

    const openSse = () => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      })
    }

    const writeSse = (event: string, payload: unknown) => {
      if (!res.writableEnded && !res.destroyed)
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
    }

    if (conversation.type === AI_CONVERSATION_TYPE.GROUP) {
      const groupResult = await this.sendGroupMessage(conversation, dto, operatorId, attachments)
      openSse()
      writeSse('user_message', { userMessage: groupResult.userMessage })
      writeSse('done', { reply: null })
      res.end()
      return
    }

    const worker = await this.loadSingleWorker(conversation.id)
    if (!worker?.status || worker.ownerUserId !== operatorId)
      throw businessError(AiErrorCode.CONVERSATION_WORKER_INVALID.message, { code: AiErrorCode.CONVERSATION_WORKER_INVALID })

    const history = await this.loadRecentSingleHistory(conversation.id)
    const userContent = this.buildUserMessageContent(dto.content, dto.clientMessageId, attachments)
    const { message: userMessage, duplicate } = await this.dataSource.transaction(manager => writeMessage(manager, conversation.id, {
      senderType: AI_MESSAGE_SENDER.USER,
      senderId: operatorId,
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
      content: userContent,
    }))

    openSse()
    const userMessageVo = this.toMessageVo(userMessage)
    writeSse('user_message', { userMessage: userMessageVo })

    if (duplicate) {
      writeSse('done', { reply: null })
      res.end()
      return
    }

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed)
        res.write(': ping\n\n')
    }, 15_000)

    try {
      const streamResult = await this.lightChatService.replyStream(
        worker,
        {
          userText: dto.content,
          history,
          attachments,
        },
        {
          onReasoningDelta: delta => writeSse('reasoning_delta', { delta }),
          onToolStart: event => writeSse('tool_start', event),
          onToolEnd: event => writeSse('tool_end', event),
          onTextDelta: delta => writeSse('text_delta', { delta }),
        },
      )

      const savedReply = await this.appendMessage(
        conversation,
        {
          senderType: AI_MESSAGE_SENDER.WORKER,
          senderId: worker.id,
          contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
          content: {
            text: streamResult.text,
            ...(streamResult.reasoning ? { reasoning: streamResult.reasoning } : {}),
            ...(streamResult.steps.length > 0 ? { steps: streamResult.steps } : {}),
            ...(streamResult.cards.length > 0 ? { cards: streamResult.cards } : {}),
          },
        },
        {
          tokenInput: streamResult.tokenInput,
          tokenOutput: streamResult.tokenOutput,
        },
      )

      writeSse('done', { reply: this.toMessageVo(savedReply) })
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      const notice = await this.appendMessage(conversation, {
        senderType: AI_MESSAGE_SENDER.SYSTEM,
        senderId: null,
        contentType: AI_MESSAGE_CONTENT_TYPE.NOTICE,
        content: { text: `员工回复失败：${message}` },
      })
      writeSse('error', { message, reply: this.toMessageVo(notice) })
    }
    finally {
      clearInterval(heartbeat)
      if (!res.writableEnded && !res.destroyed)
        res.end()
    }
  }

  /**
   * 会话内一键直派后台异步任务：
   * 单聊直接派给当前员工，群聊经 RouterAgentService 路由承接员工；
   * 自动将随附文件的结构化解析全文注入 task.goal，并在同一事务内写入用户消息 + AiTask + Outbox + TASK_CARD 消息。
   */
  async dispatchTask(
    conversationId: string,
    dto: ConversationDispatchTaskDto,
    operatorId: string,
  ): Promise<{ userMessage: Record<string, unknown>, taskCard: Record<string, unknown>, taskId: string }> {
    const conversation = await this.getOwnedConversation(conversationId, operatorId)
    const attachments = this.resolveAttachments(dto.attachmentIds, operatorId)
    const rawGoal = dto.goal.trim()

    let targetWorker: AiWorkerEntity
    let autoTitleFallback = rawGoal.split(/[\r\n]+/).map(line => line.trim()).find(Boolean) ?? '会话派单任务'

    if (conversation.type === AI_CONVERSATION_TYPE.SINGLE) {
      const singleWorker = await this.loadSingleWorker(conversation.id)
      if (!singleWorker?.status || singleWorker.ownerUserId !== operatorId)
        throw businessError(AiErrorCode.CONVERSATION_WORKER_INVALID.message, { code: AiErrorCode.CONVERSATION_WORKER_INVALID })
      targetWorker = singleWorker
    }
    else {
      const workerMembers = await this.loadGroupWorkers(conversation.id)
      if (workerMembers.length === 0)
        throw businessError(AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID.message, { code: AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID })
      const recentRows = await this.messageRepository.find({
        where: { conversationId: conversation.id },
        order: { seq: 'DESC' },
        take: 6,
      })
      const recent = recentRows
        .reverse()
        .map(row => `${row.senderType === AI_MESSAGE_SENDER.USER ? '用户' : '员工'}：${typeof row.content.text === 'string' ? row.content.text.slice(0, 80) : '（卡片消息）'}`)
      const decision = await this.routerAgentService.route({ members: workerMembers, userText: rawGoal, recent })
      targetWorker = decision.assignees[0] ?? workerMembers[0]
      if (decision.title.trim())
        autoTitleFallback = decision.title.trim()
    }

    if (this.workerService)
      await this.workerService.executionAccess(targetWorker.id)

    const trimmedInputTitle = dto.title?.trim() ?? ''
    const title = (trimmedInputTitle.length > 0 ? trimmedInputTitle : autoTitleFallback).slice(0, 120)
    const finalGoal = appendAttachmentsToGoal(rawGoal, attachments)
    const userContent = this.buildUserMessageContent(rawGoal, undefined, attachments)

    return this.dataSource.transaction(async (manager) => {
      const { message: userMsg } = await writeMessage(manager, conversation.id, {
        senderType: AI_MESSAGE_SENDER.USER,
        senderId: operatorId,
        contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
        content: userContent,
      })

      const taskRepo = manager.getRepository(AiTaskEntity)
      const created = await taskRepo.save(
        taskRepo.create({
          workerId: targetWorker.id,
          title,
          goal: finalGoal,
          status: AI_TASK_STATUS.DRAFT,
          triggerType: AI_TASK_TRIGGER.MANUAL,
          bizRef: null,
          conversationId: conversation.id,
          requireApproval: dto.requireApproval ?? false,
          orchestration: Boolean(targetWorker.enableTaskOrchestration),
          tokenInput: 0,
          tokenOutput: 0,
          stepCount: 0,
        }),
      )

      await this.outboxService.enqueue(
        {
          taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
          idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${created.id}:run`,
          connectionKey: `ai-worker:${targetWorker.id}`,
          payload: { taskId: created.id, action: 'run' },
        },
        manager,
      )

      const { message: taskCardMsg } = await writeMessage(manager, conversation.id, {
        senderType: AI_MESSAGE_SENDER.SYSTEM,
        senderId: null,
        contentType: AI_MESSAGE_CONTENT_TYPE.TASK_CARD,
        taskRef: created.id,
        content: {
          taskId: created.id,
          title,
          workerId: targetWorker.id,
          workerName: targetWorker.name,
          statusCode: AI_TASK_STATUS.DRAFT,
          status: TASK_STATUS_LABELS[AI_TASK_STATUS.DRAFT],
        },
      })

      return {
        userMessage: this.toMessageVo(userMsg),
        taskCard: this.toMessageVo(taskCardMsg),
        taskId: created.id,
      }
    })
  }

  /**
   * 群聊发送：路由决策（@ 提及直采 / LLM / 降级）→ 建 ai_task（Outbox 同事务入队）→
   * 群内贴路由通知与任务卡片。任务异步执行，结果由终态回贴。
   */
  private async sendGroupMessage(
    conversation: AiConversationEntity,
    dto: MessageSendDto,
    operatorId: string,
    attachments: ResolvedAiAttachment[] = [],
  ): Promise<{ userMessage: Record<string, unknown>, reply: null }> {
    const { content: userText, clientMessageId } = dto
    if (clientMessageId) {
      const existing = await this.messageRepository.findOne({ where: { conversationId: conversation.id, content: JsonContains({ clientMessageId }) } })
      if (existing) {
        if (existing.content.text !== userText)
          throw businessError('同一消息编号不可重复用于不同内容')
        return { userMessage: this.toMessageVo(existing), reply: null }
      }
    }
    const workerMembers = await this.loadGroupWorkers(conversation.id)
    if (workerMembers.length === 0) {
      throw businessError(AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID.message, { code: AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID })
    }

    const recentRows = await this.messageRepository.find({
      where: { conversationId: conversation.id },
      order: { seq: 'DESC' },
      take: 6,
    })
    const recent = recentRows
      .reverse()
      .map(row => `${row.senderType === AI_MESSAGE_SENDER.USER ? '用户' : '员工'}：${typeof row.content.text === 'string' ? row.content.text.slice(0, 80) : '（卡片消息）'}`)

    const decision = await this.routerAgentService.route({ members: workerMembers, userText, recent })
    const taskGoal = appendAttachmentsToGoal(decision.goal, attachments)
    const userContent = this.buildUserMessageContent(userText, clientMessageId, attachments)

    const names = decision.assignees.map(worker => worker.name).join('、')
    return this.dataSource.transaction(async (manager) => {
      const { message, duplicate } = await writeMessage(manager, conversation.id, {
        senderType: AI_MESSAGE_SENDER.USER,
        senderId: operatorId,
        contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
        content: userContent,
      })
      const result = { userMessage: this.toMessageVo(message), reply: null }
      if (duplicate)
        return result
      await writeMessage(manager, conversation.id, {
        senderType: AI_MESSAGE_SENDER.ROUTER,
        senderId: null,
        contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
        content: { text: `🗂 ${decision.rationale || '已路由'}——已派单：${names}` },
      })
      for (const worker of decision.assignees) {
        const taskRepo = manager.getRepository(AiTaskEntity)
        const created = await taskRepo.save(
          taskRepo.create({
            workerId: worker.id,
            title: decision.title,
            goal: taskGoal,
            status: AI_TASK_STATUS.DRAFT,
            triggerType: AI_TASK_TRIGGER.MANUAL,
            bizRef: null,
            conversationId: conversation.id,
            requireApproval: true,
            tokenInput: 0,
            tokenOutput: 0,
            stepCount: 0,
          }),
        )
        await this.outboxService.enqueue(
          {
            taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
            idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${created.id}:run`,
            connectionKey: `ai-worker:${worker.id}`,
            payload: { taskId: created.id, action: 'run' },
          },
          manager,
        )
        await writeMessage(manager, conversation.id, {
          senderType: AI_MESSAGE_SENDER.SYSTEM,
          senderId: null,
          contentType: AI_MESSAGE_CONTENT_TYPE.TASK_CARD,
          content: {
            taskId: created.id,
            title: decision.title,
            workerId: worker.id,
            workerName: worker.name,
            statusCode: AI_TASK_STATUS.RUNNING,
            status: '执行中',
          },
          taskRef: created.id,
        })
      }
      return result
    })
  }

  private resolveAttachments(attachmentIds: string[] | undefined, operatorId: string): ResolvedAiAttachment[] {
    if (!attachmentIds || attachmentIds.length === 0)
      return []
    if (!this.attachmentService)
      throw businessError('多模态附件服务未就绪')
    return this.attachmentService.resolveForOwner(attachmentIds, operatorId)
  }

  private buildUserMessageContent(
    text: string,
    clientMessageId: string | undefined,
    attachments: ResolvedAiAttachment[],
  ): Record<string, unknown> {
    if (attachments.length === 0) {
      return { text, clientMessageId }
    }
    const persistedAttachments = attachments.map(att => toPersistedAttachmentMeta(att.meta))
    const cards = persistedAttachments.map(meta => buildAttachmentCard(meta))
    return {
      text,
      ...(clientMessageId ? { clientMessageId } : {}),
      attachments: persistedAttachments,
      cards,
    }
  }

  /** 读取当前会话最近 6 条文本对话作为多轮上下文记忆 */
  private async loadRecentSingleHistory(
    conversationId: string,
    excludeMessageId?: string,
  ): Promise<LightChatHistoryItem[]> {
    const rows = await this.messageRepository.find({
      where: { conversationId },
      order: { seq: 'DESC' },
      take: 10,
    })
    return rows
      .filter(row =>
        row.id !== excludeMessageId
        && row.contentType === AI_MESSAGE_CONTENT_TYPE.TEXT
        && (row.senderType === AI_MESSAGE_SENDER.USER || row.senderType === AI_MESSAGE_SENDER.WORKER)
        && typeof row.content.text === 'string'
        && row.content.text.trim().length > 0,
      )
      .slice(0, 6)
      .reverse()
      .map(row => ({
        role: row.senderType === AI_MESSAGE_SENDER.USER ? ('user' as const) : ('assistant' as const),
        text: (row.content.text as string).slice(0, 1500),
      }))
  }

  /** 群聊的启用员工成员 */
  private async loadGroupWorkers(conversationId: string): Promise<AiWorkerEntity[]> {
    const members = await this.memberRepository.find({
      where: { conversationId, memberType: AI_MEMBER_TYPE.WORKER },
    })
    if (members.length === 0)
      return []
    const workers = await this.workerRepository.find({ where: { id: In(members.map(member => member.memberId)) } })
    return workers.filter(worker => worker.status)
  }

  private async appendMessage(
    conversation: AiConversationEntity,
    input: Parameters<typeof writeMessage>[2],
    usage?: { tokenInput: number, tokenOutput: number },
  ) {
    const { message } = await this.dataSource.transaction(manager => writeMessage(manager, conversation.id, { ...input, ...usage }))
    return message
  }

  /** 查 owner 的会话：不存在（含已软删 / 非本人）抛错 */
  private async getOwnedConversation(conversationId: string, operatorId: string): Promise<AiConversationEntity> {
    const conversation = await this.conversationRepository.findOne({ where: { id: conversationId, ownerUserId: operatorId } })
    if (!conversation) {
      throw businessError(AiErrorCode.CONVERSATION_NOT_EXISTS.message, { code: AiErrorCode.CONVERSATION_NOT_EXISTS })
    }
    return conversation
  }

  /** 单聊会话幂等查找（owner + worker） */
  private async findSingleConversation(ownerUserId: string, workerId: string): Promise<AiConversationEntity | null> {
    const memberRows = await this.memberRepository.find({
      where: { memberType: AI_MEMBER_TYPE.WORKER, memberId: workerId },
    })
    if (memberRows.length === 0)
      return null
    const conversations = await this.conversationRepository.find({
      where: { id: In(memberRows.map(row => row.conversationId)), ownerUserId, type: AI_CONVERSATION_TYPE.SINGLE },
    })
    return conversations[0] ?? null
  }

  /** 单聊会话的承接员工 */
  private async loadSingleWorker(conversationId: string): Promise<AiWorkerEntity | null> {
    const member = await this.memberRepository.findOne({
      where: { conversationId, memberType: AI_MEMBER_TYPE.WORKER },
    })
    if (!member)
      return null
    return this.workerRepository.findOne({ where: { id: member.memberId } })
  }

  /** 批量取会话的单聊员工（列表展示） */
  private async loadWorkerMembers(conversationIds: string[]): Promise<Map<string, AiWorkerEntity | null>> {
    if (conversationIds.length === 0)
      return new Map()
    const members = await this.memberRepository.find({
      where: { conversationId: In(conversationIds), memberType: AI_MEMBER_TYPE.WORKER },
    })
    const workerIds = [...new Set(members.map(member => member.memberId))]
    const workers = workerIds.length > 0
      ? await this.workerRepository.find({ where: { id: In(workerIds) } })
      : []
    const workerMap = new Map(workers.map(worker => [worker.id, worker]))
    return new Map(members.map(member => [member.conversationId, workerMap.get(member.memberId) ?? null]))
  }

  /** 会话出参映射 */
  private toVo(conversation: AiConversationEntity, worker: AiWorkerEntity | null): ConversationVo {
    return {
      id: conversation.id,
      type: conversation.type,
      title: conversation.title,
      ownerUserId: conversation.ownerUserId,
      lastMessageAt: conversation.lastMessageAt ? conversation.lastMessageAt.getTime() : null,
      createTime: conversation.createTime.getTime(),
      workerId: worker?.id ?? null,
      workerName: worker?.name ?? null,
      workerRoleDesc: worker?.roleDesc ?? null,
      workerStatus: worker?.status ?? null,
    }
  }

  /** 消息出参映射 */
  private toMessageVo(message: AiMessageEntity): Record<string, unknown> {
    return {
      id: message.id,
      seq: message.seq,
      senderType: message.senderType,
      senderId: message.senderId,
      contentType: message.contentType,
      content: message.content,
      taskRef: message.taskRef,
      createTime: message.createTime.getTime(),
    }
  }
}
