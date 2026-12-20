/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话服务：单聊创建（幂等复用）、会话分页、消息分页、发送入口（用户消息落库 → 轻对话直答 → worker 回复回贴）与 SSE 事件发布
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import {
  AI_CONVERSATION_TYPE,
  AI_MEMBER_TYPE,
  AI_MESSAGE_CONTENT_TYPE,
  AI_MESSAGE_SENDER,
  AI_TASK_STATUS,
  AI_TASK_TRIGGER,
} from '../ai.constants'
import { AI_OUTBOX_TASKS, AI_TASK_RUN_KEY_PREFIX } from '../ai.constants'
import { AiConversationMemberEntity } from '../entities/ai-conversation-member.entity'
import { AiConversationEntity } from '../entities/ai-conversation.entity'
import { AiMessageEntity } from '../entities/ai-message.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { LightChatService } from '../executor/light-chat.service'
import { RouterAgentService } from '../executor/router-agent.service'
import { AiStreamService } from '../stream/ai-stream.service'
import type { ConversationCreateDto, ConversationPageDto, ConversationVo, MessageSendDto } from './dto/chat.dto'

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
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    private readonly outboxService: OutboxService,
    private readonly routerAgentService: RouterAgentService,
    private readonly lightChatService: LightChatService,
    private readonly streamService: AiStreamService,
    private readonly dataSource: DataSource,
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
    return { list: list.map(message => this.toMessageVo(message)), total }
  }

  /** 发送用户消息：落库 → 轻对话直答（同步等待）→ worker 回复回贴 */
  async sendMessage(conversationId: string, dto: MessageSendDto, operatorId: string): Promise<{ userMessage: Record<string, unknown>, reply: Record<string, unknown> | null }> {
    const conversation = await this.getOwnedConversation(conversationId, operatorId)

    if (conversation.type === AI_CONVERSATION_TYPE.GROUP) {
      return this.sendGroupMessage(conversation, dto.content, operatorId)
    }

    const worker = await this.loadSingleWorker(conversation.id)
    if (!worker?.status || worker.ownerUserId !== operatorId) {
      throw businessError(AiErrorCode.CONVERSATION_WORKER_INVALID.message, { code: AiErrorCode.CONVERSATION_WORKER_INVALID })
    }

    const userMessage = await this.appendMessage(conversation, {
      senderType: AI_MESSAGE_SENDER.USER,
      senderId: operatorId,
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
      content: { text: dto.content },
    })

    // 轻对话直答（同步等待；失败落系统提示消息而非抛错——消息通道保持可读）
    let reply: Record<string, unknown> | null = null
    try {
      const { text, tokenInput, tokenOutput } = await this.lightChatService.reply(worker, dto.content)
      reply = this.toMessageVo(await this.appendMessage(conversation, {
        senderType: AI_MESSAGE_SENDER.WORKER,
        senderId: worker.id,
        contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
        content: { text },
      }, { tokenInput, tokenOutput }))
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
   * 群聊发送：路由决策（@ 提及直采 / LLM / 降级）→ 建 ai_task（Outbox 同事务入队）→
   * 群内贴路由通知与任务卡片。任务异步执行，结果由终态回贴（appendTaskOutcome）。
   */
  private async sendGroupMessage(conversation: AiConversationEntity, userText: string, operatorId: string): Promise<{ userMessage: Record<string, unknown>, reply: null }> {
    const workerMembers = await this.loadGroupWorkers(conversation.id)
    if (workerMembers.length === 0) {
      throw businessError(AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID.message, { code: AiErrorCode.CONVERSATION_GROUP_MEMBER_INVALID })
    }

    const userMessage = await this.appendMessage(conversation, {
      senderType: AI_MESSAGE_SENDER.USER,
      senderId: operatorId,
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
      content: { text: userText },
    })

    const recentRows = await this.messageRepository.find({
      where: { conversationId: conversation.id },
      order: { seq: 'DESC' },
      take: 6,
    })
    const recent = recentRows
      .reverse()
      .map(row => `${row.senderType === AI_MESSAGE_SENDER.USER ? '用户' : '员工'}：${typeof row.content.text === 'string' ? row.content.text.slice(0, 80) : '（卡片消息）'}`)

    const decision = await this.routerAgentService.route({ members: workerMembers, userText, recent })

    const names = decision.assignees.map(worker => worker.name).join('、')
    await this.appendMessage(conversation, {
      senderType: AI_MESSAGE_SENDER.ROUTER,
      senderId: null,
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
      content: { text: `🗂 ${decision.rationale || '已路由'}——已派单：${names}` },
    })

    for (const worker of decision.assignees) {
      const task = await this.dataSource.transaction(async (manager) => {
        const taskRepo = manager.getRepository(AiTaskEntity)
        const created = await taskRepo.save(
          taskRepo.create({
            workerId: worker.id,
            title: decision.title,
            goal: decision.goal,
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
            connectionKey: `ai-task:${created.id}`,
            payload: { taskId: created.id, action: 'run' },
          },
          manager,
        )
        return created
      })
      await this.appendMessage(conversation, {
        senderType: AI_MESSAGE_SENDER.SYSTEM,
        senderId: null,
        contentType: AI_MESSAGE_CONTENT_TYPE.TASK_CARD,
        content: { taskId: task.id, title: decision.title, workerName: worker.name, status: '执行中' },
        taskRef: task.id,
      })
    }

    return { userMessage: this.toMessageVo(userMessage), reply: null }
  }

  /** 任务终态回贴群聊（dispatch handler 调用）：worker 结果摘要 + 状态通知 */
  async appendTaskOutcome(conversationId: string, workerId: string, status: number, summary: string): Promise<void> {
    const conversation = await this.conversationRepository.findOne({ where: { id: conversationId } })
    if (!conversation)
      return
    const worker = await this.workerRepository.findOne({ where: { id: workerId } })
    const statusText = status === AI_TASK_STATUS.COMPLETED
      ? '已完成'
      : status === AI_TASK_STATUS.AWAITING_APPROVAL
        ? '产出待审批'
        : status === AI_TASK_STATUS.FAILED
          ? '已失败'
          : '已更新'

    if (summary) {
      await this.appendMessage(conversation, {
        senderType: AI_MESSAGE_SENDER.WORKER,
        senderId: workerId,
        contentType: AI_MESSAGE_CONTENT_TYPE.TEXT,
        content: { text: summary.slice(0, 2000) },
      })
    }
    await this.appendMessage(conversation, {
      senderType: AI_MESSAGE_SENDER.SYSTEM,
      senderId: null,
      contentType: AI_MESSAGE_CONTENT_TYPE.NOTICE,
      content: { text: `任务${statusText}${worker ? `（${worker.name}）` : ''}` },
    })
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

  /** 追加消息（seq 递增 + 最近消息时间刷新，同一事务；事务外发布 SSE 给会话所有者） */
  private async appendMessage(
    conversation: AiConversationEntity,
    input: { senderType: number, senderId: string | null, contentType: number, content: Record<string, unknown>, taskRef?: string | null },
    usage?: { tokenInput: number, tokenOutput: number },
  ): Promise<AiMessageEntity> {
    const message = await this.dataSource.transaction(async (manager) => {
      const messageRepo = manager.getRepository(AiMessageEntity)
      const seqRow = await messageRepo
        .createQueryBuilder('message')
        .select('COALESCE(MAX(message.seq), 0)', 'max')
        .where('message.conversationId = :conversationId', { conversationId: conversation.id })
        .getRawOne<{ max?: string | number }>()
      const created = await messageRepo.save(
        messageRepo.create({
          conversationId: conversation.id,
          seq: Number(seqRow?.max ?? 0) + 1,
          senderType: input.senderType,
          senderId: input.senderId,
          contentType: input.contentType,
          content: input.content,
          taskRef: input.taskRef ?? null,
          tokenInput: usage?.tokenInput ?? 0,
          tokenOutput: usage?.tokenOutput ?? 0,
        }),
      )
      await manager.getRepository(AiConversationEntity).update(conversation.id, { lastMessageAt: new Date() })
      return created
    })
    this.streamService.publish(conversation.ownerUserId, {
      type: 'message.created',
      conversationId: conversation.id,
      summary: typeof input.content.text === 'string' ? input.content.text.slice(0, 80) : '',
    })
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
