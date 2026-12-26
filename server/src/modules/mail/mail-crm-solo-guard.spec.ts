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
import { AiWorkerEntity } from '../ai/entities/ai-worker.entity'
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
      approver?: Partial<UserEntity> | null
      approval?: Partial<AiApprovalEntity> | null
      worker?: Partial<AiWorkerEntity> | null
    }) {
      const threadRepo = createRepoMock<MailThreadEntity>()
      const messageRepo = createRepoMock<MailMessageEntity>()
      const attachmentRepo = createRepoMock<MailAttachmentEntity>()
      const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
      const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
      const userRepo = createRepoMock<UserEntity>()
      const aiApprovalRepo = createRepoMock<AiApprovalEntity>()
      const aiWorkerRepo = createRepoMock<AiWorkerEntity>()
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
      const defaultApprover: Partial<UserEntity> = {
        id: 'human-owner-1',
        isAi: false,
        status: true,
      }
      ;(userRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where: { id?: string } }) => {
          if (options.user && where?.id === options.user.id)
            return Promise.resolve(options.user)
          const targetApprover = options.approver !== undefined ? options.approver : defaultApprover
          if (targetApprover && where?.id === targetApprover.id)
            return Promise.resolve(targetApprover)
          return Promise.resolve(null)
        },
      )
      ;(aiApprovalRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(options.approval ?? null)
      const defaultWorker: Partial<AiWorkerEntity> | null = options.user?.isAi
        ? { id: 'worker-1', userId: options.user.id }
        : null
      const resolvedWorker = options.worker !== undefined ? options.worker : defaultWorker
      ;(aiWorkerRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where: { userId?: string } }) => {
          if (resolvedWorker && where?.userId === resolvedWorker.userId)
            return Promise.resolve(resolvedWorker)
          return Promise.resolve(null)
        },
      )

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
          if (entity === AiWorkerEntity)
            return aiWorkerRepo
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
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
        aiWorkerRepo as unknown as Repository<AiWorkerEntity>,
      )

      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        messageService,
        storage as unknown as StorageService,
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
          workerId: 'worker-1',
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

    it('APPROVED 审批单若 approverId 为空或指向 AI/停用账号仍拦截，且 resolveUnknown 重放入口同样阻断 AI 账号', async () => {
      // approverId 指向另一个 AI 账号 -> 必须拒绝
      const aiApproverStack = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        approver: { id: 'ai-user-2', isAi: true, status: true },
        approval: {
          id: 'appr-ai-peer',
          taskId: 'task-1',
          status: AI_APPROVAL_STATUS.APPROVED,
          approverId: 'ai-user-2',
        },
      })
      await expect(
        aiApproverStack.crmPort.enqueueOneToOneMail({
          recommendationTaskId: 'rec-1',
          siteId: 'site-1',
          accountId: 'acc-1',
          toEmail: 'buyer@example.com',
          subject: 'AI 互批绕过尝试',
          bodyHtml: '<p>Bypass</p>',
          ownerId: 'ai-user-1',
          approvedAiApprovalId: 'appr-ai-peer',
        }),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')

      // approverId 为 null -> 必须拒绝
      const nullApproverStack = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        approver: null,
        approval: {
          id: 'appr-null-approver',
          taskId: 'task-1',
          status: AI_APPROVAL_STATUS.APPROVED,
          approverId: null,
        },
      })
      await expect(
        nullApproverStack.messageService.sendBrandMessage(
          {
            siteId: 'site-1',
            senderIdentityId: 'identity-1',
            toAddresses: ['buyer@example.com'],
            subject: '空审批人绕过尝试',
            bodyHtml: '<p>Bypass</p>',
          },
          'ai-user-1',
          { approvedAiApprovalId: 'appr-null-approver' },
        ),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')

      // resolveUnknown REPLAY 入口对 isAi=true 同样拦截
      ;(nullApproverStack.messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'msg-unknown-1',
        threadId: 'th-1',
        siteId: 'site-1',
        mailboxId: 'mb-1',
        deliveryStatus: MAIL_DELIVERY_STATUS.UNKNOWN,
        routingEvidence: { outboxTaskId: 'old-task', replayNo: 1 },
      })
      await expect(
        nullApproverStack.messageService.resolveUnknown(
          'msg-unknown-1',
          { resolution: 'REPLAY', note: 'AI 尝试重放外发' },
          'ai-user-1',
        ),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')

      // 审批单 workerId 不属于当前调用 AI 服务账号 -> 必须拒绝
      const mismatchWorkerStack = buildMailStack({
        user: { id: 'ai-user-1', isAi: true, status: true },
        worker: { id: 'worker-1', userId: 'ai-user-1' },
        approval: {
          id: 'appr-other-worker',
          taskId: 'task-1',
          workerId: 'worker-other',
          status: AI_APPROVAL_STATUS.APPROVED,
          approverId: 'human-owner-1',
        },
      })
      await expect(
        mismatchWorkerStack.crmPort.enqueueOneToOneMail({
          recommendationTaskId: 'rec-1',
          siteId: 'site-1',
          accountId: 'acc-1',
          toEmail: 'buyer@example.com',
          subject: '跨 AI 员工借用审批单',
          bodyHtml: '<p>Bypass</p>',
          ownerId: 'ai-user-1',
          approvedAiApprovalId: 'appr-other-worker',
        }),
      ).rejects.toThrow('未经真人显式授权，AI 员工账号禁止对外发送邮件')
    })

    it('真人账号（isAi=false）正常调用 enqueueOneToOneMail 与 sendBrandMessage 成功入队，且命中无主既有线程时补写 ownerId', async () => {
      const { messageService, crmPort, threadRepo, outboxService } = buildMailStack({
        user: { id: 'human-1', isAi: false, status: true },
      })

      const unclaimedExistingThread = {
        id: 'th-unclaimed-contact',
        siteId: 'site-1',
        accountId: 'acc-1',
        contactId: 'con-1',
        opportunityId: null,
        ownerId: null,
        subject: 'Old public pool thread',
        lastMessageAt: new Date('2026-12-25T07:00:00Z'),
        messageCount: 1,
      } as MailThreadEntity
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where?: { contactId?: string, opportunityId?: string } }) => {
          if (where?.contactId === 'con-1')
            return Promise.resolve(unclaimedExistingThread)
          return Promise.resolve(null)
        },
      )

      const portRes = await crmPort.enqueueOneToOneMail({
        recommendationTaskId: 'rec-1',
        siteId: 'site-1',
        accountId: 'acc-1',
        contactId: 'con-1',
        opportunityId: 'opp-claimed-1',
        toEmail: 'buyer@example.com',
        subject: '真人品牌回信',
        bodyHtml: '<p>Quote details</p>',
        ownerId: 'human-1',
      })
      expect(portRes.mailMessageId).toBeDefined()
      expect(unclaimedExistingThread.ownerId).toBe('human-1')
      expect(unclaimedExistingThread.opportunityId).toBe('opp-claimed-1')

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

    it('enqueueAutoReceiptMail 对超长邮箱生成 <=128 定长摘要指纹，且重复调用按指纹幂等返回既有消息', async () => {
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
        isDefault: true,
        isVerified: true,
      })

      const storedByFingerprint = new Map<string, MailMessageEntity>()
      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where: { dedupFingerprint?: string } }) => {
          if (where?.dedupFingerprint)
            return Promise.resolve(storedByFingerprint.get(where.dedupFingerprint) ?? null)
          return Promise.resolve(null)
        },
      )
      ;(messageRepo.save as ReturnType<typeof jest.fn>).mockImplementation((entity: MailMessageEntity) => {
        const record = entity as MailMessageEntity & { id?: string }
        record.id ??= 'msg-receipt-idempotent-1'
        if (record.dedupFingerprint)
          storedByFingerprint.set(record.dedupFingerprint, record)
        return Promise.resolve(record)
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

      const enqueueBrandSendTask = jest.fn(() => Promise.resolve({ task: { id: 'smtp-task-idem-1' } }))
      const messageService = {
        assertRecipientsNotSuppressed: jest.fn(() => Promise.resolve(undefined)),
        enqueueBrandSendTask,
      } as unknown as MailMessageService

      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        messageService,
        { getObject: jest.fn() } as unknown as StorageService,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      )

      const veryLongEmail = `${'international.procurement.department.director.longname'.repeat(2)}@global-enterprise-manufacturing-buyer-group.example.com`
      const inquiryId = '11111111-2222-4333-8444-555555555555'

      const first = await crmPort.enqueueAutoReceiptMail({
        siteId: 'site-1',
        toEmail: veryLongEmail,
        subject: 'Receipt',
        bodyHtml: '<p>Received</p>',
        inquiryId,
      })

      const createdMsg = messageRepo.create.mock.calls[0]?.[0] as MailMessageEntity
      expect(createdMsg.dedupFingerprint.length).toBeLessThanOrEqual(71)
      expect(createdMsg.dedupFingerprint.startsWith(`crm:auto-receipt:${inquiryId}:`)).toBe(true)

      const second = await crmPort.enqueueAutoReceiptMail({
        siteId: 'site-1',
        toEmail: veryLongEmail,
        subject: 'Receipt',
        bodyHtml: '<p>Received</p>',
        inquiryId,
      })

      expect(second).toEqual(first)
      expect(enqueueBrandSendTask).toHaveBeenCalledTimes(1)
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

    it('商机认领或改派后买家回信以 crm_opportunity.ownerId 为准创建待办与通知，并同步回写 mail_thread.ownerId', async () => {
      const messageRepo = createRepoMock<MailMessageEntity>()
      const threadRepo = createRepoMock<MailThreadEntity>()
      const routeRuleRepo = createRepoMock<MailRouteRuleEntity>()
      const activityLogRepo = createRepoMock<CrmActivityLogEntity>()
      const todoRepo = createRepoMock<CrmTodoEntity>()
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()
      const opportunityRepo = createRepoMock<CrmOpportunityEntity>()

      ;(routeRuleRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue(enabledRules)
      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockImplementation(
        ({ where }: { where: Record<string, unknown> }) => {
          if ('dedupFingerprint' in where)
            return Promise.resolve(null)
          if (where.rfcMessageId === '<init-1@safetybackpack.com>')
            return Promise.resolve({ id: 'msg-init-1', threadId: 'thread-reassigned' } as MailMessageEntity)
          return Promise.resolve(null)
        },
      )

      // 模拟公海认领/改派：线程上仍为旧 owner（或 null），但商机已归属 new-owner-88
      const staleThread = {
        id: 'thread-reassigned',
        siteId: 'site-sb',
        accountId: 'acc-88',
        contactId: 'con-88',
        opportunityId: 'opp-88',
        ownerId: 'old-owner-1',
        subject: 'Public Pool Inquiry',
        lastMessageAt: new Date('2026-12-25T08:00:00Z'),
        messageCount: 1,
      } as MailThreadEntity
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(staleThread)
      ;(opportunityRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'opp-88',
        accountId: 'acc-88',
        ownerId: 'new-owner-88',
      })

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
        undefined,
        opportunityRepo as unknown as Repository<CrmOpportunityEntity>,
      )

      await inboundService.syncFolder({
        mailbox,
        folder: 'INBOX',
        selfAddresses: ['sales@safetybackpack.com'],
        messages: [
          buildParsedMail({
            uid: 401,
            rfcMessageId: '<reply-reassigned@buyer.co>',
            inReplyTo: '<init-1@safetybackpack.com>',
            subject: 'Re: Public Pool Inquiry',
          }),
        ],
      })

      expect(staleThread.ownerId).toBe('new-owner-88')
      expect(todoRepo.save).toHaveBeenCalledTimes(1)
      expect(todoRepo.save.mock.calls[0][0].assigneeId).toBe('new-owner-88')
      expect(notificationService.dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: 'new-owner-88',
          bizId: 'opp-88',
        }),
      )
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
      expect(assertThreadAccess).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'th-1', siteId: 'site-1', ownerId: 'owner-filled' }),
        'owner-filled',
      )
      expect(threads).toHaveLength(1)
      expect(threads[0]?.messages).toHaveLength(1)
      expect(threads[0]?.messages[0]?.id).toBe('msg-src-1')
    })

    it('listThreadsByOpportunity 对无主线程同样执行 Fail-Closed 记录级校验，且拒绝泄露未归站 siteId=null 的跨站待归站邮件', async () => {
      const threadRepo = createRepoMock<MailThreadEntity>()
      const messageRepo = createRepoMock<MailMessageEntity>()
      const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
      const inquiryRepo = createRepoMock<CrmInquiryEntity>()

      // 场景 A：ownerId=null 且 creator=null 的无主线程，SELF 权限销售访问时 assertThreadAccess 抛 403 必须拦截（不可走 else 放行）
      const ownerlessThread = {
        id: 'th-ownerless',
        siteId: 'site-1',
        accountId: null,
        contactId: null,
        opportunityId: 'opp-public',
        ownerId: null,
        creator: undefined,
        subject: 'Unclaimed thread',
        lastMessageAt: new Date('2026-12-25T12:00:00Z'),
        messageCount: 1,
      } as unknown as MailThreadEntity

      ;(threadRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([ownerlessThread])

      const assertThreadAccess = jest.fn(() => Promise.reject(new BusinessError('无权访问该记录')))
      const crmPort = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        { assertThreadAccess } as unknown as MailMessageService,
        { getObject: jest.fn() } as unknown as StorageService,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
        { assertSiteAccess: jest.fn(() => Promise.resolve(undefined)) } as unknown as SiteScopeService,
      )

      const deniedResult = await crmPort.listThreadsByOpportunity({
        siteId: 'site-1',
        opportunityId: 'opp-public',
        userId: 'self-scoped-user',
      })
      expect(assertThreadAccess).toHaveBeenCalledTimes(1)
      expect(deniedResult).toEqual([])

      // 场景 B：sourceMailMessageId 指向共用邮箱内 siteId=null 的待归站邮件（不属于当前站点询盘），严禁跨站泄露
      ;(threadRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([])
      ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'msg-unassigned-other-brand',
        threadId: 'th-unassigned',
        siteId: null,
      })
      ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
        id: 'th-unassigned',
        siteId: null,
        ownerId: null,
        opportunityId: null,
        subject: 'Other brand confidential mail',
        lastMessageAt: new Date('2026-12-25T12:05:00Z'),
        messageCount: 1,
      })
      ;(inquiryRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)

      const allowAllThreadAccess = jest.fn(() => Promise.resolve(undefined))
      const crmPortAllow = new MailCrmPortService(
        messageRepo as unknown as Repository<MailMessageEntity>,
        threadRepo as unknown as Repository<MailThreadEntity>,
        senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
        { assertThreadAccess: allowAllThreadAccess } as unknown as MailMessageService,
        { getObject: jest.fn() } as unknown as StorageService,
        inquiryRepo as unknown as Repository<CrmInquiryEntity>,
        { assertSiteAccess: jest.fn(() => Promise.resolve(undefined)) } as unknown as SiteScopeService,
      )

      const leakAttempt = await crmPortAllow.listThreadsByOpportunity({
        siteId: 'site-1',
        sourceMailMessageId: 'msg-unassigned-other-brand',
        userId: 'admin-site-1',
      })
      expect(leakAttempt).toEqual([])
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
