import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailInboundService } from './inbound.service'
import type { StorageService } from '../../../common/storage/storage.interface'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import type { CrmIntakeService } from '../../crm/intake/intake.service'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import { MailInboundRecordEntity } from '../entities/mail-inbound-record.entity'
import type { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailRouteRuleEntity } from '../entities/mail-route-rule.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from '../entities/mail-unassigned-queue.entity'
import {
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_MESSAGE_KIND,
  MAIL_UNASSIGNED_QUEUE_TYPE,
} from '../mail.constants'
import type { ParsedImapMessage } from '../transport/mail-clients'

type RepoMock<T extends object> = ReturnType<typeof createRepoMock<T>>

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
    update: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    manager: {},
  }
}

function buildParsed(overrides?: Partial<ParsedImapMessage>): ParsedImapMessage {
  return {
    uid: 101,
    rfcMessageId: '<buyer-1@example.com>',
    inReplyTo: null,
    referencesIds: [],
    fromAddress: 'buyer@example.com',
    toAddresses: ['sales@brand.com'],
    ccAddresses: [],
    subject: '询价钢琴',
    bodyText: '请发最新报价',
    bodyHtml: null,
    headers: {},
    sentOrReceivedAt: new Date('2026-12-11T08:00:00Z'),
    attachments: [],
    ...overrides,
  }
}

interface TxRepoRegistry {
  messages: RepoMock<MailMessageEntity>
  threads: RepoMock<MailThreadEntity>
  unassigned: RepoMock<MailUnassignedQueueEntity>
  inboundRecords: RepoMock<MailInboundRecordEntity>
}

function buildService(overrides?: {
  messageRepo?: RepoMock<MailMessageEntity>
  routeRuleRepo?: RepoMock<MailRouteRuleEntity>
  suppressionRepo?: RepoMock<MailSuppressionListEntity>
  contactRepo?: RepoMock<CrmContactEntity>
  tx?: Partial<TxRepoRegistry>
  storageService?: StorageService
  crmIntakeService?: { intake: jest.Mock }
}) {
  const messageRepo = overrides?.messageRepo ?? createRepoMock<MailMessageEntity>()
  const routeRuleRepo = overrides?.routeRuleRepo ?? createRepoMock<MailRouteRuleEntity>()
  const suppressionRepo = overrides?.suppressionRepo ?? createRepoMock<MailSuppressionListEntity>()
  const contactRepo = overrides?.contactRepo ?? createRepoMock<CrmContactEntity>()
  const unassignedRepo = overrides?.tx?.unassigned ?? createRepoMock<MailUnassignedQueueEntity>()
  const threadRepo = overrides?.tx?.threads ?? createRepoMock<MailThreadEntity>()
  const inboundRecordRepo = overrides?.tx?.inboundRecords ?? createRepoMock<MailInboundRecordEntity>()

  const txMessageRepo = overrides?.tx?.messages ?? messageRepo

  const dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => Promise<unknown>) => {
      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === MailMessageEntity) {
            return txMessageRepo
          }
          if (entity === MailThreadEntity) {
            return threadRepo
          }
          if (entity === MailUnassignedQueueEntity) {
            return unassignedRepo
          }
          if (entity === MailInboundRecordEntity) {
            return inboundRecordRepo
          }
          return createRepoMock()
        },
      }
      return cb(manager)
    }),
  }

  const outboxService = {
    enqueue: jest.fn(() => Promise.resolve({ task: new OutboxTaskEntity(), deduplicated: false })),
  }
  const service = new MailInboundService(
    messageRepo as unknown as Repository<MailMessageEntity>,
    threadRepo as unknown as Repository<MailThreadEntity>,
    routeRuleRepo as unknown as Repository<MailRouteRuleEntity>,
    unassignedRepo as unknown as Repository<MailUnassignedQueueEntity>,
    createRepoMock<MailAttachmentEntity>() as unknown as Repository<MailAttachmentEntity>,
    suppressionRepo as unknown as Repository<MailSuppressionListEntity>,
    contactRepo as unknown as Repository<CrmContactEntity>,
    dataSource as never,
    outboxService as unknown as OutboxService,
    overrides?.storageService ?? ({ putObject: jest.fn(() => Promise.resolve({ key: `k`, size: 1, isPublic: false })) } as unknown as StorageService),
    overrides?.crmIntakeService as unknown as CrmIntakeService,
  )

  return { service, outboxService, messageRepo, threadRepo, unassignedRepo, suppressionRepo, contactRepo, routeRuleRepo, dataSource }
}

const mailbox = {
  id: 'mb-1',
  emailAddress: 'sales@brand.com',
  initialLookbackDays: 7,
  syncSentEnabled: true,
} as MailMailboxEntity

const enabledRules = [
  { mailboxId: 'mb-1', siteId: 'site-a', recipientAddress: 'sales@brand.com', routeType: 1, isEnabled: true },
  { mailboxId: 'mb-1', siteId: 'site-b', recipientAddress: 'info@brand.com', routeType: 2, isEnabled: true },
]

describe('收信归档管线', () => {
  it('同一封邮件（同 Message-ID）再次出现应只登记跨箱副本而不重复落库', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'existing-msg',
      dedupFingerprint: 'mid:x',
      direction: MAIL_DIRECTION.INBOUND,
    })
    const { service } = buildService({
      messageRepo,
      tx: { messages: messageRepo, inboundRecords: createRepoMock<MailInboundRecordEntity>() },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed()],
    })

    expect(stats.fetched).toBe(1)
    expect(stats.duplicates).toBe(1)
    expect(stats.archived).toBe(0)
  })

  it('唯一可信路由的业务来信应归站落库并转交 CRM 受理', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
    const threadRepo = createRepoMock<MailThreadEntity>()
    const crmIntakeService = { intake: jest.fn(() => Promise.resolve({ inquiryId: `inq-1` })) }
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
      crmIntakeService,
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed()],
    })

    expect(stats.archived).toBe(1)
    const intakeInput = (crmIntakeService.intake as ReturnType<typeof jest.fn>).mock.calls[0]?.[0] as {
      siteId: string
      email: string
      messageBody: string
    }
    expect(intakeInput.siteId).toBe('site-a')
    expect(intakeInput.email).toBe('buyer@example.com')
    expect(intakeInput.messageBody).toBe('请发最新报价')
    expect(unassignedRepo.create).not.toHaveBeenCalled()
  })

  it('转交 CRM 受理失败应入队受理重试任务而非静默归档', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
    const crmIntakeService = { intake: jest.fn(() => Promise.reject(new Error('SLA 策略缺失'))) }
    const { service, outboxService } = buildService({
      messageRepo,
      routeRuleRepo,
      crmIntakeService,
      tx: { messages: messageRepo, threads: createRepoMock<MailThreadEntity>(), inboundRecords: createRepoMock<MailInboundRecordEntity>() },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed()],
    })

    expect(stats.archived).toBe(1)
    expect(outboxService.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      taskType: 'mail.inbound.intake_retry',
      idempotencyKey: expect.stringContaining('mail:intake:'),
      isOutbound: false,
    }))
    const payload = (outboxService.enqueue as ReturnType<typeof jest.fn>).mock.calls[0]?.[0] as { payload: { siteId?: string } }
    expect(payload.payload.siteId).toBe('site-a')
  })

  it('未命中路由的业务来信应进入待归站队列', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([])
    const threadRepo = createRepoMock<MailThreadEntity>()
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const createSpy = jest.spyOn(unassignedRepo, 'create')
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed()],
    })

    expect(stats.archived).toBe(1)
    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
      queueType: MAIL_UNASSIGNED_QUEUE_TYPE.UNASSIGNED_INBOUND,
      status: 0,
    }))
  })

  it('抄送命中多站点别名应判歧义并记录候选站点', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([
      ...enabledRules,
      { mailboxId: 'mb-1', siteId: 'site-d', recipientAddress: 'sales@brand.com', routeType: 2, isEnabled: true },
    ])
    const threadRepo = createRepoMock<MailThreadEntity>()
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const createSpy = jest.spyOn(unassignedRepo, 'create')
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
    })

    await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed()],
    })

    const created = createSpy.mock.calls[0]?.[0] as MailUnassignedQueueEntity
    expect(created.candidateSiteIds.sort()).toEqual(['site-a', 'site-d'])
    expect(created.reason).toContain('多个站点')
  })

  it('自发回流邮件应标注 message_kind 且不进待归站队列、不触发 CRM', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([])
    const threadRepo = createRepoMock<MailThreadEntity>()
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const createSpy = jest.spyOn(unassignedRepo, 'create')
    const crmIntakeService = { intake: jest.fn() }
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
      crmIntakeService,
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed({ fromAddress: 'sales@brand.com' })],
    })

    expect(stats.archived).toBe(1)
    expect(createSpy).not.toHaveBeenCalled()
    expect(crmIntakeService.intake).not.toHaveBeenCalled()
    const savedMessage = jest.spyOn(messageRepo, 'save').mock.calls
    const saved = savedMessage.map(call => call[0])
      .find(entity => 'messageKind' in entity && entity.dedupFingerprint?.startsWith('mid:'))
    expect(saved?.messageKind).toBe(MAIL_MESSAGE_KIND.SELF_LOOP)
  })

  it('Sent 文件夹未命中业务线程与已知联系人时应只落元数据进待确认清单', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    const threadRepo = createRepoMock<MailThreadEntity>()
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const createSpy = jest.spyOn(unassignedRepo, 'create')
    const contactRepo = createRepoMock<CrmContactEntity>()
    ;(contactRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      contactRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'Sent',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed({ fromAddress: 'sales@brand.com', toAddresses: ['someone@else.com'] })],
    })

    expect(stats.pendingConfirm).toBe(1)
    const created = createSpy.mock.calls[0]?.[0] as MailUnassignedQueueEntity
    expect(created.queueType).toBe(MAIL_UNASSIGNED_QUEUE_TYPE.CLIENT_SENT_CONFIRM)
    const savedMessages = jest.spyOn(messageRepo, 'save').mock.calls
      .map(call => call[0])
    const archived = savedMessages.find(entity => entity.direction === MAIL_DIRECTION.CLIENT_SENT_ARCHIVE)
    expect(archived?.bodyText).toBeNull()
    expect(archived?.bodyHtmlSanitized).toBeNull()
  })

  it('Sent 文件夹收件人命中 CRM 已知联系人应直接归档正文（ADR-06 条件 b）', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    const threadRepo = createRepoMock<MailThreadEntity>()
    const unassignedRepo = createRepoMock<MailUnassignedQueueEntity>()
    const contactRepo = createRepoMock<CrmContactEntity>()
    ;(contactRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'contact-1', primaryEmail: 'buyer@example.com' })
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      contactRepo,
      tx: { messages: messageRepo, threads: threadRepo, unassigned: unassignedRepo },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'Sent',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed({ fromAddress: 'sales@brand.com', toAddresses: ['buyer@example.com'], bodyText: '报价见正文' })],
    })

    expect(stats.pendingConfirm).toBe(0)
    expect(stats.archived).toBe(1)
  })

  it('In-Reply-To 命中既有线程应归并而非新建线程', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    // 第一次 findOne：去重指纹未命中；第二次：rfcMessageId 归并命中
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      if ('dedupFingerprint' in where)
        return null
      if (where.rfcMessageId === '<out-1@brand.com>')
        return { id: 'existing-out', threadId: 'thread-9' }
      return null
    })
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
    const threadRepo = createRepoMock<MailThreadEntity>()
    const existingThread = { id: 'thread-9', siteId: 'site-a', messageCount: 1 }
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existingThread)
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo },
    })

    const stats = await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed({ inReplyTo: '<out-1@brand.com>' })],
    })

    expect(stats.archived).toBe(1)
    expect(existingThread.messageCount).toBe(2)
    // 归并既有线程后不再触发 CRM 受理（既有线程由 CRM 侧跟踪）
    expect(threadRepo.save).toHaveBeenCalled()
  })

  it('NDR 退信应将关联出站消息置 BOUNCED 并把失败地址写入抑制名单', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const outbound = {
      id: 'out-1',
      rfcMessageId: '<out-1@brand.com>',
      direction: MAIL_DIRECTION.CRM_OUTBOUND,
      deliveryStatus: MAIL_DELIVERY_STATUS.SMTP_ACCEPTED,
      toAddresses: ['buyer@example.com'],
      routingEvidence: {},
    }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      if ('dedupFingerprint' in where)
        return null
      if (where.rfcMessageId === '<out-1@brand.com>' && where.direction === MAIL_DIRECTION.CRM_OUTBOUND)
        return outbound
      return null
    })
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([])
    const threadRepo = createRepoMock<MailThreadEntity>()
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    const suppressionFindOne = suppressionRepo.findOne
    suppressionFindOne.mockResolvedValue(null)
    const suppressionSaveSpy = jest.spyOn(suppressionRepo, 'save')
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      suppressionRepo,
      tx: { messages: messageRepo, threads: threadRepo },
    })

    await service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed({
        fromAddress: 'mailer-daemon@mx.example.com',
        toAddresses: ['sales@brand.com'],
        inReplyTo: '<out-1@brand.com>',
        subject: 'Undelivered Mail Returned to Sender',
      })],
    })

    expect(outbound.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.BOUNCED)
    const savedSuppression = suppressionSaveSpy.mock.calls[0]?.[0]
    expect(savedSuppression.email).toBe('buyer@example.com')
    expect(savedSuppression.reasonType).toBe(2)
  })

  it('单封落库失败应中止本轮并向上抛错（游标不推进）', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
    ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([])
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.save as ReturnType<typeof jest.fn>).mockRejectedValue(new Error('数据库写入失败'))
    const { service } = buildService({
      messageRepo,
      routeRuleRepo,
      tx: { messages: messageRepo, threads: threadRepo },
    })

    await expect(service.syncFolder({
      mailbox,
      folder: 'INBOX',
      selfAddresses: ['sales@brand.com'],
      messages: [buildParsed(), buildParsed({ uid: 102, rfcMessageId: '<buyer-2@example.com>' })],
    })).rejects.toThrow('数据库写入失败')
  })
})
