import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailSmtpSendHandler } from './delivery/smtp-send.handler'
import { MailAttachmentEntity } from './entities/mail-attachment.entity'
import { MailInboundRecordEntity } from './entities/mail-inbound-record.entity'
import { MailMailboxEntity } from './entities/mail-mailbox.entity'
import { MailMessageEntity } from './entities/mail-message.entity'
import { MailRouteRuleEntity } from './entities/mail-route-rule.entity'
import { MailSenderIdentityEntity } from './entities/mail-sender-identity.entity'
import { MailSuppressionListEntity } from './entities/mail-suppression-list.entity'
import { MailThreadEntity } from './entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from './entities/mail-unassigned-queue.entity'
import { MailInboundService } from './inbound/inbound.service'
import { MailCrmPortService } from './mail-crm-port.service'
import {
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_MESSAGE_KIND,
} from './mail.constants'
import type { MailMailboxService } from './mailbox/mailbox.service'
import { MailMessageService } from './message/message.service'
import type { MailSmtpClient, ParsedImapMessage } from './transport/mail-clients'
import { BusinessError } from '../../common/exceptions/business-error'
import type { StorageService } from '../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../worker/outbox.service'
import { AI_APPROVAL_STATUS } from '../ai/ai.constants'
import { AiApprovalEntity } from '../ai/entities/ai-approval.entity'
import { CmsSiteEntity } from '../cms/entities/cms-site.entity'
import {
  CrmAiTriagePortRegistry,
  CrmQuotePortRegistry,
} from '../crm/crm-ports.registry'
import { CRM_TODO_STATUS, CRM_TODO_TYPE } from '../crm/crm.constants'
import { CrmAccountEntity } from '../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../crm/entities/crm-activity-log.entity'
import { CrmContactEntity } from '../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../crm/entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../crm/entities/crm-todo.entity'
import type { CrmFirstResponseService } from '../crm/intake/first-response.service'
import type { CrmIntakeService } from '../crm/intake/intake.service'
import { NOTIFICATION_BIZ_TYPES } from '../notification/notification.constants'
import type { NotificationService } from '../notification/notification.service'
import { UserEntity } from '../system/entities/user.entity'
import type { SiteScopeService } from '../system/scope/site-scope.service'

function createRepoMock<T extends object>() {
  let seq = 1
  const repo = {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    findOneBy: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => {
      const record = entity as T & { id?: string }
      record.id ??= `mock-id-${seq++}`
      return Promise.resolve(record as T)
    }),
    create: jest.fn((entity: Partial<T>): T => ({
      ...entity,
      createTime: new Date(),
      updateTime: new Date(),
    } as T)),
    update: jest.fn<() => Promise<unknown>>().mockResolvedValue({ affected: 1 }),
    count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    manager: {
      connection: {
        transaction: jest.fn<(cb: (em: unknown) => Promise<unknown>) => Promise<unknown>>(),
      },
    },
  }
  return repo
}

describe('Mail-CRM 单人与 AI 协同硬门禁及双向联动契约', () => {
  describe('契约 1：AI 员工账号未获真人显式授权禁止对外发信', () => {
    function buildMailStack(options: {
      user: Partial<UserEntity> | null
      approval?: Partial<AiApprovalEntity> | null
    }) {
      const threadRepo = createRepoMock<MailThreadEntity>()
      const messageRepo = createRepoMock<MailMessageEntity>()
      const attachmentRepo = createRepoMock<MailAttachmentEntity>()
      const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
      const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
      const userRepo = createRepoMock<UserEntity>()
      const aiApprovalRepo = createRepoMock<AiApprovalEntity>()
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()

      ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'identity-1',
        siteId: 'site-1',
        mailboxId: 'mb-1',
        fromEmail: 'sales@poenyhome.com',
        replyToEmail: 'sales@poenyhome.com',
        isDefault: true,
        isVerified: true,
      })
      ;(userRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(options.user)
      ;(aiApprovalRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(options.approval ?? null)

      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === MailThreadEntity)
            return threadRepo
          if (entity === MailMessageEntity)
            return messageRepo
          if (entity === MailAttachmentEntity)
            return attachmentRepo
          if (entity === MailSenderIdentityEntity)
            return senderIdentityRepo
          if (entity === UserEntity)
            return userRepo
          if (entity === AiApprovalEntity)
            return aiApprovalRepo
          if (entity === CrmInquiryEntity)
            return inquiryRepo
          return createRepoMock()
        },
      }
      messageRepo.manager.connection.transaction.mockImplementation(cb => cb(manager))

      const outboxService = {
        enqueue: jest.fn(() => Promise.resolve({ task: { id: 'outbox-1' }, deduplicated: false })),
        cancelTask: jest.fn(() => Promise.resolve(true)),
      }
      const siteScopeService = {
        assertSiteAccess: jest.fn(() => Promise.resolve(undefined)),
        assertRecordAccess: jest.fn(() => Promise.resolve(undefined)),
      }
      const dataSource = {
        transaction: jest.fn((cb: (em: unknown) => Promise<unknown>) => cb(manager)),
      }
      const storage = {
        getObject: jest.fn(() => Promise.resolve(Buffer.from('pdf'))),
      }

      const messageService = new MailMessageService(
        threadRepo as unknown as Repository<MailThreadEntity>,
        messageRepo as unknown as Repository<MailMessageEntity>,
        attachmentRepo as unknown as Repository<MailAttachmentEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        suppressionRepo as unknown as Repository<MailSuppressionListEntity>,
        createRepoMock<MailUnassignedQueueEntity>() as unknown as Repository<MailUnassignedQueueEntity>,
        createRepoMock<MailMailboxEntity>() as unknown as Repository<MailMailboxEntity>,
        createRepoMock<CmsSiteEntity>() as unknown as Repository<CmsSiteEntity>,
        createRepoMock<CrmAccountEntity>() as unknown as Repository<CrmAccountEntity>,
        createRepoMock<CrmContactEntity>() as unknown as Repository<CrmContactEntity>,
        createRepoMock<CrmOpportunityEntity>() as unknown as Repository<CrmOpportunityEntity>,
        userRepo as unknown as Repository<UserEntity>,
        outboxService as unknown as OutboxService,
        siteScopeService as unknown as SiteScopeService,
        dataSource as never,
        undefined,
        aiApprovalRepo as unknown as Repository<AiApprovalEntity>,
      )

      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        messageService,
        storage as unknown as StorageService,
        userRepo as unknown as Repository<UserEntity>,
        aiApprovalRepo as unknown as Repository<AiApprovalEntity>,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
        siteScopeService as unknown as SiteScopeService,
      )

      return { messageService, crmPort, messageRepo, threadRepo, outboxService, siteScopeService }
    }

    it('isAi=true 且无已批准审批单时，enqueueOneToOneMail 与 sendBrandMessage 均抛 BusinessError 拒绝外发', async () => {
      const { messageService, crmPort, outboxService } = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        approval: null,
      })

      await expect(
        crmPort.enqueueOneToOneMail({
          recommendationTaskId: 'rec-1',
          siteId: 'site-1',
          accountId: 'acc-1',
          toEmail: 'buyer@example.com',
          subject: 'AI 擅自报价',
          bodyHtml: '<p>Hello</p>',
          ownerId: 'ai-user-1',
        }),
      ).rejects.toThrow(new BusinessError('未经真人显式授权，AI 员工账号禁止对外发送邮件'))

      await expect(
        messageService.sendBrandMessage(
          {
            siteId: 'site-1',
            senderIdentityId: 'identity-1',
            toAddresses: ['buyer@example.com'],
            subject: 'AI 擅自外发',
            bodyHtml: '<p>Hello</p>',
          },
          'ai-user-1',
        ),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')

      expect(outboxService.enqueue).not.toHaveBeenCalled()
    })

    it('isAi=true 但传入 PENDING 状态审批单时同样拦截，传入 APPROVED 审批单时放行', async () => {
      const pendingStack = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        approval: {
          id: 'appr-pending',
          taskId: 'task-1',
          status: AI_APPROVAL_STATUS.PENDING,
          approverId: null,
        },
      })

      await expect(
        pendingStack.crmPort.enqueueOneToOneMail({
          recommendationTaskId: 'rec-1',
          siteId: 'site-1',
          accountId: 'acc-1',
          toEmail: 'buyer@example.com',
          subject: '待审批外发',
          bodyHtml: '<p>Hello</p>',
          ownerId: 'ai-user-1',
          approvedAiApprovalId: 'appr-pending',
        }),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')

      const approvedStack = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        approval: {
          id: 'appr-ok',
          taskId: 'task-1',
          status: AI_APPROVAL_STATUS.APPROVED,
          approverId: 'human-owner-1',
        },
      })

      const res = await approvedStack.crmPort.enqueueOneToOneMail({
        recommendationTaskId: 'rec-1',
        siteId: 'site-1',
        accountId: 'acc-1',
        toEmail: 'buyer@example.com',
        subject: '经真人批准发信',
        bodyHtml: '<p>Approved</p>',
        ownerId: 'ai-user-1',
        approvedAiApprovalId: 'appr-ok',
      })

      expect(res.mailMessageId).toBeDefined()
      expect(approvedStack.outboxService.enqueue).toHaveBeenCalledTimes(1)
    })

    it('真人账号（isAi=false）正常调用 enqueueOneToOneMail 与 sendBrandMessage 成功入队', async () => {
      const { messageService, crmPort, outboxService } = buildMailStack({
        user: { id: 'human-1', isAi: false, status: true },
      })

      const portRes = await crmPort.enqueueOneToOneMail({
        recommendationTaskId: 'rec-1',
        siteId: 'site-1',
        accountId: 'acc-1',
        toEmail: 'buyer@example.com',
        subject: '真人品牌回信',
        bodyHtml: '<p>Quote details</p>',
        ownerId: 'human-1',
      })
      expect(portRes.mailMessageId).toBeDefined()

      const msgVo = await messageService.sendBrandMessage(
        {
          siteId: 'site-1',
          senderIdentityId: 'identity-1',
          toAddresses: ['buyer@example.com'],
          subject: '真人直接发信',
          bodyHtml: '<p>Follow up</p>',
        },
        'human-1',
      )
      expect(msgVo.direction).toBe(MAIL_DIRECTION.CRM_OUTBOUND)
      expect(outboxService.enqueue).toHaveBeenCalledTimes(2)
    })
  })

  describe('契约 2：买家固定模板回执标记 AUTO_REPLY 且 SMTP 250 OK 不写入人工首复时长', () => {
    it('enqueueAutoReceiptMail 落库 messageKind=AUTO_REPLY (1)，且 MailSmtpSendHandler 跳过 recordVerifiedFirstResponse', async () => {
      const threadRepo = createRepoMock<MailThreadEntity>()
      const messageRepo = createRepoMock<MailMessageEntity>()
      const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()

      ;(senderIdentityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'identity-default',
        siteId: 'site-1',
        mailboxId: 'mb-1',
        fromEmail: 'noreply@poenyhome.com',
        replyToEmail: 'sales@poenyhome.com',
        displayName: 'Poenyhome Support',
        isDefault: true,
        isVerified: true,
      })
      ;(inquiryRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'inq-100',
        siteId: 'site-1',
        accountId: 'acc-100',
        contactId: 'con-100',
        opportunityId: 'opp-100',
        ownerId: 'owner-1',
      })

      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === MailThreadEntity)
            return threadRepo
          if (entity === MailMessageEntity)
            return messageRepo
          if (entity === MailSenderIdentityEntity)
            return senderIdentityRepo
          if (entity === CrmInquiryEntity)
            return inquiryRepo
          return createRepoMock()
        },
      }
      messageRepo.manager.connection.transaction.mockImplementation(cb => cb(manager))

      const messageService = {
        assertRecipientsNotSuppressed: jest.fn(() => Promise.resolve(undefined)),
        enqueueBrandSendTask: jest.fn(() => Promise.resolve({ task: { id: 'smtp-task-auto' } })),
        checkSuppressionBatch: jest.fn(() => Promise.resolve({ suppressedEmails: [] as string[] })),
      } as unknown as MailMessageService

      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        messageService,
        { getObject: jest.fn() } as unknown as StorageService,
        undefined,
        undefined,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      )

      const sendResult = await crmPort.enqueueAutoReceiptMail({
        siteId: 'site-1',
        toEmail: 'Buyer@Example.com',
        subject: 'We have received your inquiry INQ-20261225-0001',
        bodyHtml: '<p>Thank you for contacting Poenyhome.</p>',
        inquiryId: 'inq-100',
        ownerId: 'owner-1',
      })

      expect(sendResult.outboxTaskId).toBe('smtp-task-auto')
      const createdMessage = messageRepo.create.mock.calls[0]?.[0] as MailMessageEntity
      expect(createdMessage.messageKind).toBe(MAIL_MESSAGE_KIND.AUTO_REPLY)
      expect(createdMessage.direction).toBe(MAIL_DIRECTION.CRM_OUTBOUND)
      expect(createdMessage.toAddresses).toEqual(['buyer@example.com'])

      const savedMessage = (await messageRepo.save.mock.results[0]?.value) as MailMessageEntity
      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(savedMessage)
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: savedMessage.threadId,
        opportunityId: 'opp-100',
      })

      const mailboxRepo = createRepoMock<MailMailboxEntity>()
      ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'mb-1',
        isEnabled: true,
        name: 'Poenyhome',
        emailAddress: 'noreply@poenyhome.com',
      })

      const firstResponseService = {
        recordVerifiedFirstResponse: jest.fn(() =>
          Promise.resolve({ updated: true, firstResponseAt: new Date(), firstResponseDurationSec: 30 }),
        ),
      }

      const smtpHandler = new MailSmtpSendHandler(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        mailboxRepo as unknown as Repository<MailMailboxEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        createRepoMock<MailAttachmentEntity>() as unknown as Repository<MailAttachmentEntity>,
        {
          buildSmtpConfig: jest.fn(() => ({
            host: 'smtp.poenyhome.com',
            port: 465,
            tls: true,
            username: 'noreply@poenyhome.com',
            passwordPlain: 'secret',
          })),
        } as unknown as MailMailboxService,
        messageService,
        {
          send: jest.fn(() => Promise.resolve({ messageId: '<auto-250@poenyhome.com>' })),
        } as unknown as MailSmtpClient,
        firstResponseService as unknown as CrmFirstResponseService,
        { getObject: jest.fn() } as unknown as StorageService,
      )

      const outcome = await smtpHandler.handle({
        id: 'smtp-task-auto',
        payload: { mailMessageId: savedMessage.id, replayNo: 1 },
      } as unknown as OutboxTaskEntity)

      expect(outcome.outcome).toBe('succeeded')
      expect(savedMessage.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)
      expect(firstResponseService.recordVerifiedFirstResponse).not.toHaveBeenCalled()
    })
  })

  describe('契约 3 & 4：邮箱入站回填 CRM 线程上下文 & 已有商机线程买家回信联动', () => {
    const mailbox = {
      id: 'mb-1',
      emailAddress: 'sales@safetybackpack.com',
      initialLookbackDays: 7,
      syncSentEnabled: true,
    } as MailMailboxEntity

    const enabledRules = [
      {
        mailboxId: 'mb-1',
        siteId: 'site-sb',
        recipientAddress: 'sales@safetybackpack.com',
        routeType: 1,
        isEnabled: true,
      },
    ] as MailRouteRuleEntity[]

    function buildParsedMail(overrides?: Partial<ParsedImapMessage>): ParsedImapMessage {
      return {
        uid: 201,
        rfcMessageId: '<inbound-201@buyer.co>',
        inReplyTo: null,
        referencesIds: [],
        fromAddress: 'Alex@Buyer.co',
        toAddresses: ['sales@safetybackpack.com'],
        ccAddresses: [],
        subject: 'RFQ for ANSI Eyewash 200 pcs',
        bodyText: 'Please quote FOB Shanghai for 200 units.',
        bodyHtml: '<p>Please quote FOB Shanghai for 200 units.</p>',
        headers: {},
        sentOrReceivedAt: new Date('2026-12-25T10:00:00Z'),
        attachments: [],
        ...overrides,
      }
    }

    it('新外部业务邮件经 CRM 受理后，将 accountId/contactId/opportunityId/ownerId 回填至 mail_thread', async () => {
      const messageRepo = createRepoMock<MailMessageEntity>()
      const threadRepo = createRepoMock<MailThreadEntity>()
      const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
      ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()
      ;(inquiryRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'inq-new-1',
        accountId: 'acc-new-1',
        contactId: 'con-new-1',
        opportunityId: 'opp-new-1',
        ownerId: 'owner-solo-1',
      })

      const dataSource = {
        transaction: jest.fn((cb: (em: unknown) => Promise<unknown>) =>
          cb({
            getRepository: (entity: unknown) => {
              if (entity === MailMessageEntity)
                return messageRepo
              if (entity === MailThreadEntity)
                return threadRepo
              if (entity === MailInboundRecordEntity)
                return createRepoMock<MailInboundRecordEntity>()
              if (entity === MailUnassignedQueueEntity)
                return createRepoMock<MailUnassignedQueueEntity>()
              return createRepoMock()
            },
          }),
        ),
      }

      const crmIntakeService = {
        intake: jest.fn(() =>
          Promise.resolve({
            inquiryId: 'inq-new-1',
            inquiryNo: 'INQ-20261225-0001',
            assignmentStatus: 2,
            deduplicated: false,
          }),
        ),
      }

      const inboundService = new MailInboundService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        routeRuleRepo as unknown as Repository<MailRouteRuleEntity>,
        createRepoMock<MailUnassignedQueueEntity>() as unknown as Repository<MailUnassignedQueueEntity>,
        createRepoMock<MailAttachmentEntity>() as unknown as Repository<MailAttachmentEntity>,
        createRepoMock<MailSuppressionListEntity>() as unknown as Repository<MailSuppressionListEntity>,
        createRepoMock<CrmContactEntity>() as unknown as Repository<CrmContactEntity>,
        dataSource as never,
        { enqueue: jest.fn() } as unknown as OutboxService,
        undefined,
        crmIntakeService as unknown as CrmIntakeService,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      )

      const stats = await inboundService.syncFolder({
        mailbox,
        folder: 'INBOX',
        selfAddresses: ['sales@safetybackpack.com'],
        messages: [buildParsedMail()],
      })

      expect(stats.archived).toBe(1)
      const lastSavedThread = threadRepo.save.mock.calls.at(-1)?.[0]
      expect(lastSavedThread).toEqual(
        expect.objectContaining({
          accountId: 'acc-new-1',
          contactId: 'con-new-1',
          opportunityId: 'opp-new-1',
          ownerId: 'owner-solo-1',
        }),
      )
    })

    it('买家回复已有带 opportunityId 的业务线程时，写 BUYER_MAIL_REPLIED 时间线、去重创建待办并推送深链通知', async () => {
      const messageRepo = createRepoMock<MailMessageEntity>()
      const threadRepo = createRepoMock<MailThreadEntity>()
      const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
      const activityLogRepo = createRepoMock<CrmActivityLogEntity>()
      const todoRepo = createRepoMock<CrmTodoEntity>()
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()

      ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where: Record<string, unknown> }) => {
          if ('dedupFingerprint' in where)
            return Promise.resolve(null)
          if (where.rfcMessageId === '<outbound-quote-1@safetybackpack.com>')
            return Promise.resolve({ id: 'msg-out-1', threadId: 'thread-opp-1' } as MailMessageEntity)
          return Promise.resolve(null)
        },
      )

      const existingThread = {
        id: 'thread-opp-1',
        siteId: 'site-sb',
        accountId: 'acc-9',
        contactId: 'con-9',
        opportunityId: 'opp-9',
        ownerId: 'owner-solo-1',
        subject: 'Quote QT-20261225-0001',
        lastMessageAt: new Date('2026-12-25T09:00:00Z'),
        messageCount: 2,
      } as MailThreadEntity
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existingThread)

      const notificationService = {
        dispatchNotification: jest.fn(() => Promise.resolve({ deduplicated: false })),
      }

      const dataSource = {
        transaction: jest.fn((cb: (em: unknown) => Promise<unknown>) =>
          cb({
            findOne: jest.fn(() => Promise.resolve(null)),
            existsBy: jest.fn(() => Promise.resolve(false)),
            getRepository: (entity: unknown) => {
              if (entity === MailMessageEntity)
                return messageRepo
              if (entity === MailThreadEntity)
                return threadRepo
              if (entity === CrmActivityLogEntity)
                return activityLogRepo
              if (entity === CrmTodoEntity)
                return todoRepo
              return createRepoMock()
            },
          }),
        ),
      }

      const inboundService = new MailInboundService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        routeRuleRepo as unknown as Repository<MailRouteRuleEntity>,
        createRepoMock<MailUnassignedQueueEntity>() as unknown as Repository<MailUnassignedQueueEntity>,
        createRepoMock<MailAttachmentEntity>() as unknown as Repository<MailAttachmentEntity>,
        createRepoMock<MailSuppressionListEntity>() as unknown as Repository<MailSuppressionListEntity>,
        createRepoMock<CrmContactEntity>() as unknown as Repository<CrmContactEntity>,
        dataSource as never,
        { enqueue: jest.fn() } as unknown as OutboxService,
        undefined,
        undefined,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
        activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
        todoRepo as unknown as Repository<CrmTodoEntity>,
        notificationService as unknown as NotificationService,
      )

      // 第 1 封买家回信：无未完成跟进待办，应新建待办
      ;(todoRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValueOnce(null)
      await inboundService.syncFolder({
        mailbox,
        folder: 'INBOX',
        selfAddresses: ['sales@safetybackpack.com'],
        messages: [
          buildParsedMail({
            uid: 301,
            rfcMessageId: '<buyer-reply-1@buyer.co>',
            inReplyTo: '<outbound-quote-1@safetybackpack.com>',
            subject: 'Re: Quote QT-20261225-0001',
          }),
        ],
      })

      expect(activityLogRepo.save).toHaveBeenCalledTimes(1)
      const savedActivity = activityLogRepo.save.mock.calls[0][0]
      expect(savedActivity.activityType).toBe('BUYER_MAIL_REPLIED')
      expect(savedActivity.opportunityId).toBe('opp-9')
      expect(savedActivity.summary).toContain('alex@buyer.co')
      expect(savedActivity.summary).toContain('Re: Quote QT-20261225-0001')
      expect(savedActivity.metadata).toEqual(
        expect.objectContaining({
          mailThreadId: 'thread-opp-1',
          mailMessageId: expect.any(String),
        }),
      )

      expect(todoRepo.save).toHaveBeenCalledTimes(1)
      const savedTodo = todoRepo.save.mock.calls[0][0]
      expect(savedTodo.todoType).toBe(CRM_TODO_TYPE.FOLLOW_UP)
      expect(savedTodo.status).toBe(CRM_TODO_STATUS.PENDING)
      expect(savedTodo.assigneeId).toBe('owner-solo-1')
      expect(savedTodo.opportunityId).toBe('opp-9')
      expect(savedTodo.title).toContain('买家新邮件回复待跟进：Re: Quote QT-20261225-0001')
      expect(savedTodo.dueAt).toBeInstanceOf(Date)

      expect(notificationService.dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: 'owner-solo-1',
          bizType: NOTIFICATION_BIZ_TYPES.CRM_OPPORTUNITY,
          bizId: 'opp-9',
          deepLinkPath: '/crm/inquiry?opportunityId=opp-9',
        }),
      )

      // 第 2 封买家连续追问：已存在 PENDING 待办，不重复创建待办，但照常记录时间线与通知
      ;(todoRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValueOnce(savedTodo)
      await inboundService.syncFolder({
        mailbox,
        folder: 'INBOX',
        selfAddresses: ['sales@safetybackpack.com'],
        messages: [
          buildParsedMail({
            uid: 302,
            rfcMessageId: '<buyer-reply-2@buyer.co>',
            inReplyTo: '<outbound-quote-1@safetybackpack.com>',
            subject: 'Re: Quote QT-20261225-0001 (Add logo?)',
          }),
        ],
      })

      expect(activityLogRepo.save).toHaveBeenCalledTimes(2)
      expect(todoRepo.save).toHaveBeenCalledTimes(1)
      expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(2)
    })
  })

  describe('附加端口契约：listThreadsByOpportunity / backfillThreadCrmContext / AI & Quote 端口注册表', () => {
    it('listThreadsByOpportunity 强制校验 SiteScopeService 并按时间正序返回线程消息流，backfillThreadCrmContext 仅填充空字段', async () => {
      const threadRepo = createRepoMock<MailThreadEntity>()
      const messageRepo = createRepoMock<MailMessageEntity>()
      const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()

      const thread = {
        id: 'th-1',
        siteId: 'site-1',
        accountId: 'acc-existing',
        contactId: null,
        opportunityId: null,
        ownerId: null,
        subject: 'Enquiry thread',
        lastMessageAt: new Date('2026-12-25T11:00:00Z'),
        messageCount: 1,
      } as MailThreadEntity

      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'msg-src-1',
        threadId: 'th-1',
      })
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(thread)
      ;(threadRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([thread])
      ;(messageRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([
        {
          id: 'msg-src-1',
          threadId: 'th-1',
          direction: MAIL_DIRECTION.INBOUND,
          messageKind: MAIL_MESSAGE_KIND.BUSINESS,
          fromAddress: 'buyer@co.com',
          toAddresses: ['sales@poenyhome.com'],
          subject: 'Enquiry thread',
          bodyText: 'Hello',
          bodyHtmlSanitized: '<p>Hello</p>',
          deliveryStatus: MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT,
          sentOrReceivedAt: new Date('2026-12-25T11:00:00Z'),
        },
      ])

      const siteScopeService = {
        assertSiteAccess: jest.fn(() => Promise.resolve(undefined)),
      }
      const assertThreadAccess = jest.fn(() => Promise.resolve(undefined))
      const messageService = {
        assertThreadAccess,
      } as unknown as MailMessageService

      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        messageService,
        { getObject: jest.fn() } as unknown as StorageService,
        undefined,
        undefined,
        undefined,
        siteScopeService as unknown as SiteScopeService,
      )

      await crmPort.backfillThreadCrmContext({
        mailMessageId: 'msg-src-1',
        accountId: 'acc-should-not-overwrite',
        contactId: 'con-filled',
        opportunityId: 'opp-filled',
        ownerId: 'owner-filled',
      })

      expect(thread.accountId).toBe('acc-existing')
      expect(thread.contactId).toBe('con-filled')
      expect(thread.opportunityId).toBe('opp-filled')
      expect(thread.ownerId).toBe('owner-filled')

      const threads = await crmPort.listThreadsByOpportunity({
        siteId: 'site-1',
        opportunityId: 'opp-filled',
        userId: 'owner-filled',
      })

      expect(siteScopeService.assertSiteAccess).toHaveBeenCalledWith('owner-filled', 'site-1')
      expect(assertThreadAccess).toHaveBeenCalledWith(thread, 'owner-filled')
      expect(threads).toHaveLength(1)
      expect(threads[0]?.messages).toHaveLength(1)
      expect(threads[0]?.messages[0]?.id).toBe('msg-src-1')
    })

    it('CrmAiTriagePortRegistry 与 CrmQuotePortRegistry 支持单次注册与安全委托', async () => {
      const aiRegistry = new CrmAiTriagePortRegistry()
      expect(aiRegistry.hasPort()).toBe(false)
      expect(
        await aiRegistry.dispatchInquiryTriage({
          inquiryId: 'inq-1',
          siteId: 'site-1',
          workerId: 'w-1',
          ownerUserId: 'u-1',
        }),
      ).toBeNull()

      aiRegistry.register({
        dispatchInquiryTriage: jest.fn(() => Promise.resolve({ taskId: 'ai-task-1' })),
      })
      expect(aiRegistry.hasPort()).toBe(true)
      expect(
        await aiRegistry.dispatchInquiryTriage({
          inquiryId: 'inq-1',
          siteId: 'site-1',
          workerId: 'w-1',
          ownerUserId: 'u-1',
        }),
      ).toEqual({ taskId: 'ai-task-1' })
      expect(() =>
        aiRegistry.register({ dispatchInquiryTriage: jest.fn(() => Promise.resolve(null)) }),
      ).toThrow('重复注册 CrmAiTriagePort')

      const quoteRegistry = new CrmQuotePortRegistry()
      expect(quoteRegistry.hasPort()).toBe(false)
      expect(await quoteRegistry.listQuotesByOpportunity('opp-1', 'u-1')).toEqual([])

      quoteRegistry.register({
        listQuotesByOpportunity: jest.fn(() => Promise.resolve([{ id: 'q-1' }])),
        createDraftFromInquiry: jest.fn(() => Promise.resolve({ id: 'q-draft' })),
        sendQuoteFromInquiry: jest.fn(() => Promise.resolve(undefined)),
      })
      expect(quoteRegistry.hasPort()).toBe(true)
      expect(await quoteRegistry.listQuotesByOpportunity('opp-1', 'u-1')).toEqual([{ id: 'q-1' }])
    })
  })
})
