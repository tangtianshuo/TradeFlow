import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { DataSource } from 'typeorm'
import type { Repository } from 'typeorm'

import { AiChatService } from './chat.service'
import { AI_CONVERSATION_TYPE, AI_MEMBER_TYPE, AI_MESSAGE_CONTENT_TYPE, AI_TASK_STATUS } from '../ai.constants'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiConversationMemberEntity } from '../entities/ai-conversation-member.entity'
import { AiConversationEntity } from '../entities/ai-conversation.entity'
import { AiMessageEntity } from '../entities/ai-message.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { LightChatService } from '../executor/light-chat.service'
import { publishTaskState } from '../task/task-progress'

const OWNER_ID = '00000000-0000-4000-8000-000000007001'
const WORKER_ID = '00000000-0000-4000-8000-000000007002'
const CONV_ID = '00000000-0000-4000-8000-000000007003'

function buildConversation(): AiConversationEntity {
  const conversation = new AiConversationEntity()
  conversation.id = CONV_ID
  conversation.type = AI_CONVERSATION_TYPE.SINGLE
  conversation.title = '询盘分诊员'
  conversation.ownerUserId = OWNER_ID
  conversation.lastMessageAt = null
  return conversation
}

describe('AiChatService（单聊会话与消息）', () => {
  let service: AiChatService
  let dataSource: DataSource
  let conversations: AiConversationEntity[]
  let members: { conversationId: string, memberType: number, memberId: string }[]
  interface MessageRow { id?: string, conversationId: string, seq: number, content: Record<string, unknown>, senderType: number, senderId: string | null, tokenInput: number, tokenOutput: number, createTime: Date, updateTime: Date }
  let messages: MessageRow[]
  let workerEnabled: boolean
  let lightReply: jest.Mock<(worker: unknown, text: string) => Promise<{ text: string, tokenInput: number, tokenOutput: number }>>
  let published: { userId: string, event: { summary: string } }[]
  let tasks: { id?: string }[]

  beforeEach(() => {
    conversations = []
    members = []
    messages = []
    workerEnabled = true
    published = []
    tasks = []
    lightReply = jest.fn(() => Promise.resolve({ text: '您好，已收到。', tokenInput: 100, tokenOutput: 20 }))

    const conversationRepo = {
      findOne: jest.fn((criteria: { where: { id: string, ownerUserId: string } }) =>
        Promise.resolve(conversations.find(c => c.id === criteria.where.id && (!criteria.where.ownerUserId || c.ownerUserId === criteria.where.ownerUserId)) ?? null)),
      find: jest.fn((criteria: { where: { id?: unknown, ownerUserId: string, type: number } }) => {
        let rows = conversations.filter(c => c.ownerUserId === criteria.where.ownerUserId && c.type === criteria.where.type)
        const ids = criteria.where.id
        if (ids && typeof ids === 'object' && Array.isArray((ids as { value?: unknown }).value)) {
          const allow = (ids as { value: string[] }).value
          rows = rows.filter(c => allow.includes(c.id))
        }
        return Promise.resolve(rows)
      }),
      save: jest.fn((entity: AiConversationEntity) => {
        entity.id ??= CONV_ID
        entity.createTime = new Date()
        entity.updateTime = new Date()
        conversations.push(entity)
        return Promise.resolve(entity)
      }),
      create: (entity: Partial<AiConversationEntity>) => ({ ...entity }) as AiConversationEntity,
      update: jest.fn(() => Promise.resolve({})),
      createQueryBuilder: jest.fn(() => {
        const qb = {} as Record<string, unknown>
        qb.where = () => qb
        qb.andWhere = () => qb
        qb.orderBy = () => qb
        qb.skip = () => qb
        qb.take = () => qb
        qb.getManyAndCount = () => Promise.resolve([[...conversations], conversations.length])
        return qb
      }),
    } as unknown as Repository<AiConversationEntity>

    const memberRepo = {
      find: jest.fn((criteria?: { where?: { conversationId?: string, memberType?: number, memberId?: string } }) => {
        let rows = [...members]
        if (criteria?.where?.conversationId)
          rows = rows.filter(row => row.conversationId === criteria.where!.conversationId)
        if (criteria?.where?.memberType !== undefined)
          rows = rows.filter(row => row.memberType === criteria.where!.memberType)
        if (criteria?.where?.memberId)
          rows = rows.filter(row => row.memberId === criteria.where!.memberId)
        return Promise.resolve(rows)
      }),
      findOne: jest.fn((criteria: { where: { conversationId: string, memberType: number } }) =>
        Promise.resolve(members.find(row => row.conversationId === criteria.where.conversationId && row.memberType === criteria.where.memberType) ?? null)),
      insert: jest.fn((rows: { conversationId: string, memberType: number, memberId: string }[]) => {
        members.push(...rows)
        return Promise.resolve({})
      }),
    } as unknown as Repository<never>

    const messageRepo = {
      findOne: ({ where }: { where: { conversationId: string, content: { value: { clientMessageId: string } } } }) =>
        Promise.resolve(messages.find(m => m.conversationId === where.conversationId && m.content.clientMessageId === where.content.value.clientMessageId)),
      find: jest.fn((criteria: { where: { conversationId: string }, order?: unknown, skip?: number, take?: number }) => {
        let rows = messages.filter(m => m.conversationId === criteria.where.conversationId)
        rows.sort((a, b) => b.seq - a.seq)
        rows = rows.slice(criteria.skip ?? 0, (criteria.skip ?? 0) + (criteria.take ?? 20))
        void criteria
        return Promise.resolve(rows as never)
      }),
      count: jest.fn((criteria: { where: { conversationId: string } }) =>
        Promise.resolve(messages.filter(m => m.conversationId === criteria.where.conversationId).length)),
      save: jest.fn((input: { id?: string, conversationId: string, seq: number, content: Record<string, unknown>, senderType: number, senderId: string | null, tokenInput: number, tokenOutput: number }) => {
        const entity = input as MessageRow
        entity.id ??= `msg-${messages.length + 1}`
        entity.createTime = new Date()
        entity.updateTime = new Date()
        messages.push(entity)
        return Promise.resolve(entity)
      }),
      create: (entity: Partial<unknown>) => ({ ...(entity as object) }),
      createQueryBuilder: jest.fn(() => {
        const qb = {} as Record<string, unknown>
        qb.select = () => qb
        qb.where = () => qb
        qb.getRawOne = () => Promise.resolve({ max: messages.length })
        return qb
      }),
    } as unknown as Repository<AiMessageEntity>

    const workerRepo = {
      findOne: jest.fn(() =>
        Promise.resolve({ id: WORKER_ID, name: '询盘分诊员', roleDesc: '', ownerUserId: OWNER_ID, status: workerEnabled } as unknown as AiWorkerEntity)),
      find: jest.fn(() => Promise.resolve([{ id: WORKER_ID, name: '询盘分诊员', roleDesc: '', ownerUserId: OWNER_ID, status: true }] as unknown as AiWorkerEntity[])),
    } as unknown as Repository<AiWorkerEntity>

    const txRepos = new Map<unknown, object>([
      [AiConversationEntity, conversationRepo],
      [AiConversationMemberEntity, memberRepo],
      [AiMessageEntity, messageRepo],
      [AiWorkerEntity, workerRepo],
    ])
    dataSource = {
      transaction: async <T>(work: (manager: { query: unknown, getRepository: (target: unknown) => object }) => Promise<T>): Promise<T> =>
        work({
          query: (_sql: string, args: string[]) => published.push(JSON.parse(args[0]) as { userId: string, event: { summary: string } }),
          getRepository: (target: unknown) => {
            const repo = txRepos.get(target)
            if (!repo)
              throw new Error('事务桩未注册')
            return repo
          },
        }),
    } as unknown as DataSource

    const lightChatService = { reply: lightReply } as unknown as LightChatService

    const taskRepoStub = {
      save: jest.fn((entity: { id?: string }) => {
        entity.id ??= `task-${tasks.length + 1}`
        tasks.push(entity)
        return Promise.resolve(entity)
      }),
      create: (entity: Partial<unknown>) => ({ ...(entity as object) }),
    } as unknown as Repository<AiTaskEntity>
    txRepos.set(AiTaskEntity, taskRepoStub)
    const outboxService = {
      enqueue: jest.fn(() => Promise.resolve({ task: {}, deduplicated: false })),
    } as unknown as never
    const routerAgentService = {
      route: jest.fn(() => Promise.resolve({
        assignees: [{ id: WORKER_ID, name: '询盘分诊员' }],
        title: '路由标题',
        goal: '路由目标',
        rationale: '测试路由',
        byRule: false,
      })),
    } as unknown as never

    service = new AiChatService(
      conversationRepo,
      memberRepo as unknown as Repository<AiConversationMemberEntity>,
      messageRepo,
      workerRepo,
      outboxService,
      routerAgentService,
      lightChatService,
      dataSource,
    )
  })

  it('单聊会话应幂等复用（同 owner 同 worker 不重复建）', async () => {
    const first = await service.createSingle({ workerId: WORKER_ID }, OWNER_ID)
    const second = await service.createSingle({ workerId: WORKER_ID }, OWNER_ID)
    expect(first.id).toBe(second.id)
    expect(conversations).toHaveLength(1)
    // 成员：owner + worker 两条
    expect(members.filter(m => m.memberType === AI_MEMBER_TYPE.USER)).toHaveLength(1)
    expect(members.filter(m => m.memberType === AI_MEMBER_TYPE.WORKER)).toHaveLength(1)
  })

  it('单聊对象停用时应拒绝建会话', async () => {
    workerEnabled = false
    await expect(service.createSingle({ workerId: WORKER_ID }, OWNER_ID)).rejects.toMatchObject({
      code: AiErrorCode.CONVERSATION_WORKER_INVALID.code,
    })
  })

  it('非会话所有者发言应拒绝', async () => {
    conversations.push(buildConversation())
    await expect(service.getMessages(CONV_ID, '00000000-0000-4000-8000-000000009999', 1, 20)).rejects.toMatchObject({
      code: AiErrorCode.CONVERSATION_NOT_EXISTS.code,
    })
  })

  it('发送消息应落用户消息与员工回复并发布 SSE', async () => {
    conversations.push(buildConversation())
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })
    const { userMessage, reply } = await service.sendMessage(CONV_ID, { content: '帮我看看商品库' }, OWNER_ID)
    expect(String((userMessage.content as { text: string }).text)).toBe('帮我看看商品库')
    expect(String((reply?.content as { text: string }).text)).toBe('您好，已收到。')
    expect(messages).toHaveLength(2)
    // worker 消息携带轻对话 token
    const workerMessage = messages.find(m => m.senderType === 1)
    expect(workerMessage?.tokenInput).toBe(100)
    expect(published.length).toBe(2)
  })

  it('同会话使用同一消息编号重试不会再次调用模型', async () => {
    conversations.push(buildConversation())
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })
    const dto = { content: '你好', clientMessageId: 'a'.repeat(32) }
    const first = await service.sendMessage(CONV_ID, dto, OWNER_ID)
    const retry = await service.sendMessage(CONV_ID, dto, OWNER_ID)
    expect(retry.userMessage.id).toBe(first.userMessage.id)
    expect(lightReply).toHaveBeenCalledTimes(1)
    expect(messages).toHaveLength(2)
  })

  it('群聊重试仅生成一张任务卡，待审批时展示快照，完成后回贴结果', async () => {
    conversations.push(Object.assign(buildConversation(), { type: AI_CONVERSATION_TYPE.GROUP }))
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })
    const dto = { content: '起草回复', clientMessageId: 'a'.repeat(32) }
    const first = await service.sendMessage(CONV_ID, dto, OWNER_ID)
    const retry = await service.sendMessage(CONV_ID, dto, OWNER_ID)
    expect(retry.userMessage.id).toBe(first.userMessage.id)
    expect(tasks).toHaveLength(1)
    expect(messages).toHaveLength(3)
    expect(messages[2]).toMatchObject({ contentType: AI_MESSAGE_CONTENT_TYPE.TASK_CARD, taskRef: 'task-1' })

    const task = Object.assign(new AiTaskEntity(), tasks[0])
    task.status = AI_TASK_STATUS.AWAITING_APPROVAL
    const approval = new AiApprovalEntity()
    approval.id = 'approval-1'
    approval.actionSnapshot = { kind: 'task_report', resultSummary: '回复全文' }
    await dataSource.transaction(manager => publishTaskState(manager, task, approval))
    expect(messages[3]).toMatchObject({
      contentType: AI_MESSAGE_CONTENT_TYPE.APPROVAL, taskRef: task.id,
      content: { approvalId: approval.id, ...approval.actionSnapshot },
    })
    task.status = AI_TASK_STATUS.COMPLETED
    task.resultSummary = '回复全文'
    await dataSource.transaction(manager => publishTaskState(manager, task))
    expect(messages[4]).toMatchObject({
      contentType: AI_MESSAGE_CONTENT_TYPE.TEXT, taskRef: task.id,
      content: { text: expect.stringContaining('回复全文') },
    })
  })

  it('轻对话失败应落系统提示消息（通道保持可读）', async () => {
    conversations.push(buildConversation())
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })
    lightReply.mockRejectedValue(new Error('模型配置不可用'))
    const { reply } = await service.sendMessage(CONV_ID, { content: '在吗' }, OWNER_ID)
    const notice = (reply?.content as { text: string }).text
    expect(notice).toContain('员工回复失败')
    expect(messages).toHaveLength(2)
  })

  it('会话内直派任务 dispatchTask 应注入附件解析全文、同事务入队 Outbox 并回贴 TASK_CARD', async () => {
    conversations.push(buildConversation())
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })

    const attachmentId = '00000000-0000-4000-8000-000000009001'
    const attachmentStub = {
      resolveForOwner: jest.fn(() => [
        {
          meta: {
            id: attachmentId,
            fileName: 'new-products.csv',
            mimeType: 'text/csv',
            size: 512,
            kind: 'spreadsheet' as const,
            summary: '3 列 · 2 行数据',
            columns: ['spuCode', 'nameEn', 'capacity'],
            rowCount: 2,
          },
          ownerUserId: OWNER_ID,
          extractedText: '| spuCode | nameEn | capacity |\n| --- | --- | --- |\n| SPU-901 | Titanium Mug | 450mL |',
          expiresAt: Date.now() + 60_000,
        },
      ]),
    }
    ;(service as unknown as { attachmentService: unknown }).attachmentService = attachmentStub

    const result = await service.dispatchTask(
      CONV_ID,
      {
        goal: '按表格新建 SPU-901 并上架到 poenyhome',
        attachmentIds: [attachmentId],
      },
      OWNER_ID,
    )

    expect(result.taskId).toBe('task-1')
    expect(tasks).toHaveLength(1)
    const savedTask = tasks[0] as { goal?: string, conversationId?: string }
    expect(savedTask.conversationId).toBe(CONV_ID)
    expect(savedTask.goal).toContain('--- 随附文件解析数据 ---')
    expect(savedTask.goal).toContain('SPU-901')

    expect(result.userMessage.content).toMatchObject({
      text: '按表格新建 SPU-901 并上架到 poenyhome',
      cards: [expect.objectContaining({ kind: 'file_parse', attachmentId })],
    })
    expect(result.taskCard).toMatchObject({
      contentType: AI_MESSAGE_CONTENT_TYPE.TASK_CARD,
      taskRef: 'task-1',
      content: expect.objectContaining({
        taskId: 'task-1',
        workerId: WORKER_ID,
        statusCode: AI_TASK_STATUS.DRAFT,
        status: '待领取',
      }),
    })
  })

  it('streamMessage 应输出 user_message / reasoning_delta / tool_start / tool_end / text_delta / done 完整 SSE 帧序列并持久化回复与卡片', async () => {
    conversations.push(buildConversation())
    members.push({ conversationId: CONV_ID, memberType: AI_MEMBER_TYPE.WORKER, memberId: WORKER_ID })

    ;(service as unknown as { lightChatService: Record<string, unknown> }).lightChatService = {
      reply: lightReply,
      replyStream: jest.fn((_worker: unknown, _input: unknown, hooks: {
        onReasoningDelta?: (d: string) => void
        onToolStart?: (e: unknown) => void
        onToolEnd?: (e: unknown) => void
        onTextDelta?: (d: string) => void
      }) => {
        hooks.onReasoningDelta?.('正在核查站群健康...')
        hooks.onToolStart?.({ stepId: 'step-1', tool: 'inspect_sites_ops', label: '巡检独立站群状态', argsSummary: '' })
        const card = { kind: 'site_ops', summary: { totalSites: 2 }, sites: [] }
        hooks.onToolEnd?.({
          stepId: 'step-1',
          tool: 'inspect_sites_ops',
          label: '巡检独立站群状态',
          status: 'succeeded',
          durationMs: 42,
          resultSummary: '巡检 2 个站点（0 异常）',
          cards: [card],
        })
        hooks.onTextDelta?.('双站均正常运行。')
        return Promise.resolve({
          text: '双站均正常运行。',
          reasoning: '正在核查站群健康...',
          steps: [
            {
              stepId: 'step-1',
              tool: 'inspect_sites_ops',
              label: '巡检独立站群状态',
              argsSummary: '',
              status: 'succeeded',
              durationMs: 42,
              resultSummary: '巡检 2 个站点（0 异常）',
            },
          ],
          cards: [card],
          tokenInput: 150,
          tokenOutput: 45,
        })
      }),
    }

    const chunks: string[] = []
    let ended = false
    const mockRes = {
      writableEnded: false,
      destroyed: false,
      writeHead: jest.fn(),
      write: jest.fn((chunk: string) => {
        chunks.push(chunk)
        return true
      }),
      end: jest.fn(() => {
        ended = true
        mockRes.writableEnded = true
      }),
    }

    await service.streamMessage(CONV_ID, { content: '巡检独立站状态' }, OWNER_ID, mockRes as never)

    expect(ended).toBe(true)
    const fullStream = chunks.join('')
    expect(fullStream).toContain('event: user_message\n')
    expect(fullStream).toContain('event: reasoning_delta\n')
    expect(fullStream).toContain('event: tool_start\n')
    expect(fullStream).toContain('event: tool_end\n')
    expect(fullStream).toContain('event: text_delta\n')
    expect(fullStream).toContain('event: done\n')
    expect(messages).toHaveLength(2)
    expect(messages[1]?.content).toMatchObject({
      text: '双站均正常运行。',
      reasoning: '正在核查站群健康...',
      cards: [{ kind: 'site_ops' }],
    })
  })
})
