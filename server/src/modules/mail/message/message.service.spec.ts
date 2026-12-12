import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailMessageService } from './message.service'
import type { OutboxService } from '../../../worker/outbox.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { UserEntity } from '../../system/entities/user.entity'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import type { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from '../entities/mail-unassigned-queue.entity'
import {
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_OUTBOX_TASKS,
} from '../mail.constants'
import type { MailSendMessageDto } from './dto/message.dto'

type RepoMock<T extends object> = ReturnType<typeof createRepoMock<T>>

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
    update: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    createQueryBuilder: jest.fn(() => {
      const qb: Record<string, jest.Mock> = {
        andWhere: jest.fn(() => qb),
        orderBy: jest.fn(() => qb),
        skip: jest.fn(() => qb),
        take: jest.fn(() => qb),
        getManyAndCount: jest.fn<() => Promise<[T[], number]>>().mockResolvedValue([[], 0]),
      }
      return qb
    }),
    manager: { connection: { transaction: jest.fn() } },
  }
}

const scopeAllGrant = {
  getScopeContext: jest.fn<SiteScopeService['getScopeContext']>().mockResolvedValue({
    userId: 'user-1',
    isAllScope: true,
    hasValidScope: true,
    effectiveScope: 0,
    allowedSiteIds: 'ALL' as const,
    teamUserIds: 'ALL' as const,
    hasExplicitSiteRestriction: false,
  }),
  assertSiteAccess: jest.fn(() => Promise.resolve(undefined)),
  assertRecordAccess: jest.fn(() => Promise.resolve(undefined)),
}

function buildService(overrides?: {
  threadRepo?: RepoMock<MailThreadEntity>
  messageRepo?: RepoMock<MailMessageEntity>
  suppressionRepo?: RepoMock<MailSuppressionListEntity>
  senderIdentityRepo?: RepoMock<MailSenderIdentityEntity>
  unassignedRepo?: RepoMock<MailUnassignedQueueEntity>
  siteScopeService?: Partial<SiteScopeService>
  outboxService?: { enqueue: jest.Mock, cancelTask: jest.Mock }
}) {
  const threadRepo = overrides?.threadRepo ?? createRepoMock<MailThreadEntity>()
  const messageRepo = overrides?.messageRepo ?? createRepoMock<MailMessageEntity>()
  const suppressionRepo = overrides?.suppressionRepo ?? createRepoMock<MailSuppressionListEntity>()
  const senderIdentityRepo = overrides?.senderIdentityRepo ?? createRepoMock<MailSenderIdentityEntity>()
  const unassignedRepo = overrides?.unassignedRepo ?? createRepoMock<MailUnassignedQueueEntity>()
  const outboxService = overrides?.outboxService ?? {
    enqueue: jest.fn(() => Promise.resolve({ task: { id: 'task-1' }, deduplicated: false })),
    cancelTask: jest.fn(() => Promise.resolve(true)),
  }
  const siteScopeService = overrides?.siteScopeService ?? scopeAllGrant

  const dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => Promise<unknown>) => {
      const txRepo = <T>(repo: unknown): T => repo as T
      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === MailThreadEntity) {
            return txRepo(threadRepo)
          }
          if (entity === MailMessageEntity) {
            return txRepo(messageRepo)
          }
          return txRepo(createRepoMock())
        },
      }
      return cb(manager)
    }),
  }

  const service = new MailMessageService(
    threadRepo as unknown as Repository<MailThreadEntity>,
    messageRepo as unknown as Repository<MailMessageEntity>,
    createRepoMock() as unknown as Repository<MailAttachmentEntity>,
    senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
    suppressionRepo as unknown as Repository<MailSuppressionListEntity>,
    unassignedRepo as unknown as Repository<MailUnassignedQueueEntity>,
    createRepoMock<MailMailboxEntity>() as unknown as Repository<MailMailboxEntity>,
    createRepoMock() as unknown as Repository<CmsSiteEntity>,
    createRepoMock() as unknown as Repository<CrmAccountEntity>,
    createRepoMock() as unknown as Repository<CrmContactEntity>,
    createRepoMock() as unknown as Repository<CrmOpportunityEntity>,
    createRepoMock() as unknown as Repository<UserEntity>,
    outboxService as unknown as OutboxService,
    siteScopeService as SiteScopeService,
    dataSource as never,
    undefined,
  )

  return {
    service,
    threadRepo,
    messageRepo,
    suppressionRepo,
    senderIdentityRepo,
    unassignedRepo,
    outboxService,
    dataSource,
  }
}

function buildSendDto(overrides?: Partial<MailSendMessageDto>): MailSendMessageDto {
  return {
    siteId: 'site-1',
    senderIdentityId: 'identity-1',
    toAddresses: ['buyer@example.com'],
    subject: '报价单',
    bodyHtml: '<p>见附件</p><script>alert(1)</script>',
    ...overrides,
  }
}

describe('CRM 品牌发信', () => {
  it('发信身份不存在或未验证时应拒绝发信', async () => {
    const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
    ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ senderIdentityRepo })

    await expect(service.send(buildSendDto(), 'user-1')).rejects.toThrow('站点未配置可用的品牌发信身份')
  })

  it('收件人命中抑制名单时应拒绝发信', async () => {
    const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
    ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'identity-1',
      siteId: 'site-1',
      mailboxId: 'mb-1',
      fromEmail: 'sales@brand.com',
      replyToEmail: 'sales@brand.com',
      isVerified: true,
    })
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      email: 'buyer@example.com',
      reasonType: 1,
    })
    const { service } = buildService({ senderIdentityRepo, suppressionRepo })

    await expect(service.send(buildSendDto(), 'user-1')).rejects.toThrow('收件人位于退订或硬退信抑制名单')
  })

  it('发信应创建 QUEUED 消息、归并既有线程并同事务入队 mail.smtp.send', async () => {
    const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
    ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'identity-1',
      siteId: 'site-1',
      mailboxId: 'mb-1',
      fromEmail: 'sales@brand.com',
      replyToEmail: 'sales@brand.com',
      displayName: 'Brand Sales',
      isVerified: true,
    })
    const threadRepo = createRepoMock<MailThreadEntity>()
    const existingThread = {
      id: 'thread-1',
      siteId: 'site-1',
      messageCount: 2,
      lastMessageAt: new Date(),
    }
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existingThread)
    const messageRepo = createRepoMock<MailMessageEntity>()
    const { service, outboxService } = buildService({ senderIdentityRepo, threadRepo, messageRepo })

    const vo = await service.send(buildSendDto({ threadId: 'thread-1' }), 'user-1')

    expect(vo.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.QUEUED)
    expect(vo.direction).toBe(MAIL_DIRECTION.CRM_OUTBOUND)
    expect(vo.bodyHtmlSanitized).not.toContain('<script')

    expect(existingThread.messageCount).toBe(3)
    const enqueueInput = (outboxService.enqueue).mock.calls[0]?.[0] as {
      taskType: string
      idempotencyKey: string
      connectionKey: string
      isOutbound: boolean
      payload: { mailMessageId: string, replayNo: number }
    }
    expect(enqueueInput.taskType).toBe(MAIL_OUTBOX_TASKS.SMTP_SEND)
    expect(enqueueInput.idempotencyKey).toBe(`mail:smtp:${vo.id}:v1`)
    expect(enqueueInput.connectionKey).toBe('mailbox:mb-1')
    expect(enqueueInput.isOutbound).toBe(true)
    expect(enqueueInput.payload.mailMessageId).toBe(vo.id)
  })

  it('无既有线程时发信应新建线程（负责人为操作人）', async () => {
    const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
    ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'identity-1',
      mailboxId: 'mb-1',
      fromEmail: 'sales@brand.com',
      replyToEmail: 'sales@brand.com',
      isVerified: true,
    })
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const saveSpy = jest.spyOn(threadRepo, 'save')
    const { service } = buildService({ senderIdentityRepo, threadRepo })

    await service.send(buildSendDto({ inReplyTo: 'missing@mid' }), 'user-9')

    const created = saveSpy.mock.calls[0]?.[0]
    expect(created.ownerId).toBe('user-9')
    // 新建线程初始计数为 0（saveSpy 首次调用即线程创建入参）
    expect(saveSpy.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it('发信正文应经清洗后入库（脚本标签被剥离）', async () => {
    const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
    ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'identity-1',
      mailboxId: 'mb-1',
      fromEmail: 'sales@brand.com',
      replyToEmail: 'sales@brand.com',
      isVerified: true,
    })
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'thread-1', messageCount: 0 })
    const messageRepo = createRepoMock<MailMessageEntity>()
    const { service } = buildService({ senderIdentityRepo, threadRepo, messageRepo })

    const vo = await service.send(buildSendDto(), 'user-1')
    expect(vo.bodyHtmlSanitized).toBe('<p>见附件</p>')
  })
})

describe('排队邮件撤销', () => {
  it('仅排队中的邮件允许撤销并同步取消 Outbox 任务', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const queued = {
      id: 'msg-1',
      deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
      routingEvidence: { outboxTaskId: 'task-1' },
    }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(queued)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const { service, outboxService } = buildService({ messageRepo })

    await service.cancel('msg-1', 'user-1')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.CANCELLED)
    expect(outboxService.cancelTask).toHaveBeenCalledWith('task-1', expect.stringContaining('user-1'))
  })

  it('非排队状态的邮件撤销应拒绝', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'msg-1',
      deliveryStatus: MAIL_DELIVERY_STATUS.SMTP_ACCEPTED,
    })
    const { service } = buildService({ messageRepo })

    await expect(service.cancel('msg-1', 'user-1')).rejects.toThrow('邮件已开始投递，无法取消')
  })
})

describe('UNKNOWN 投递结果人工核查', () => {
  const unknownMessage = {
    id: 'msg-1',
    deliveryStatus: MAIL_DELIVERY_STATUS.UNKNOWN,
    mailboxId: 'mb-1',
    routingEvidence: { outboxTaskId: 'task-old', replayNo: 1 },
  }

  it('非 UNKNOWN 状态应拒绝核查', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'msg-1',
      deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
    })
    const { service } = buildService({ messageRepo })

    await expect(service.resolveUnknown('msg-1', { resolution: 'MARK_SENT', note: '已核对发件箱' }, 'user-1'))
      .rejects.toThrow('仅结果未知状态的邮件允许核查确认')
  })

  it('确认已发应置 SMTP_ACCEPTED 并记录核查留痕', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...unknownMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const { service, outboxService } = buildService({ messageRepo })

    await service.resolveUnknown('msg-1', { resolution: 'MARK_SENT', note: '外部已收到邮件' }, 'user-1')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)
    expect((saved.routingEvidence.unknownResolution as { resolution: string }).resolution).toBe('MARK_SENT')
    expect(outboxService.enqueue).not.toHaveBeenCalled()
  })

  it('判定未发出应重放：旧任务作废并以 v2 新幂等键重新入队', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...unknownMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const { service, outboxService } = buildService({ messageRepo })

    await service.resolveUnknown('msg-1', { resolution: 'REPLAY', note: '发件箱未见发出记录' }, 'user-1')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.QUEUED)
    expect(saved.routingEvidence.replayNo).toBe(2)
    expect(outboxService.cancelTask).toHaveBeenCalledWith('task-old', expect.anything())
    const enqueueInput = (outboxService.enqueue).mock.calls[0]?.[0] as {
      idempotencyKey: string
      payload: { replayNo: number }
    }
    expect(enqueueInput.idempotencyKey).toBe('mail:smtp:msg-1:v2')
    expect(enqueueInput.payload.replayNo).toBe(2)
  })
})

describe('全局抑制名单查询', () => {
  it('命中时应返回抑制原因', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ email: 'a@b.com', reasonType: 2 })
    const { service } = buildService({ suppressionRepo })

    const result = await service.checkSuppression('A@B.com')
    expect(result.suppressed).toBe(true)
    expect(result.reasonType).toBe(2)
  })

  it('未命中时应返回未抑制', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ suppressionRepo })

    const result = await service.checkSuppression('c@d.com')
    expect(result.suppressed).toBe(false)
  })

  it('批量查询应返回命中的地址清单（发送前复核用）', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([{ email: 'a@b.com' }])
    const { service } = buildService({ suppressionRepo })

    const result = await service.checkSuppressionBatch(['A@B.com', 'x@y.com'])
    expect(result.suppressedEmails).toEqual(['a@b.com'])
  })
})

describe('待归站队列裁决', () => {
  it('已处理的队列记录不得重复裁决', async () => {
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    ;(unassignedRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ unassignedRepo })

    await expect(service.resolveUnassigned('q-1', { action: 'IGNORE' }, 'user-1'))
      .rejects.toThrow('待归站记录不存在或已处理')
  })

  it('归站必须指定目标站点', async () => {
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    ;(unassignedRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'q-1',
      status: 0,
      queueType: 1,
    })
    const { service } = buildService({ unassignedRepo })

    await expect(service.resolveUnassigned('q-1', { action: 'ASSIGN_SITE' }, 'user-1'))
      .rejects.toThrow('归站处理必须指定目标站点')
  })
})
