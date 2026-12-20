import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { CrmFirstResponseService } from '../../crm/intake/first-response.service'
import { MailAttachmentEntity } from '../entities/mail-attachment.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MAIL_DELIVERY_STATUS } from '../mail.constants'
import { MailSmtpSendHandler } from './smtp-send.handler'
import type { MailMailboxService } from '../mailbox/mailbox.service'
import type { MailMessageService } from '../message/message.service'
import { SmtpUnknownDeliveryError } from '../transport/mail-clients'
import type { MailSmtpClient } from '../transport/mail-clients'

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
  }
}

function buildTask(mailMessageId: string): OutboxTaskEntity {
  return { id: 'task-1', payload: { mailMessageId, replayNo: 1 } } as unknown as OutboxTaskEntity
}

/** 收窄 OutboxTaskOutcome：仅 succeeded 分支返回 result（缺失时为空对象） */
function succeededResult(
  outcome: Awaited<ReturnType<MailSmtpSendHandler['handle']>>,
): Record<string, unknown> {
  return outcome.outcome === 'succeeded' ? (outcome.result ?? {}) : {}
}

function buildHandler(overrides?: {
  messageRepo?: ReturnType<typeof createRepoMock<MailMessageEntity>>
  smtpClient?: Partial<MailSmtpClient>
  mailboxService?: { recordSyncFailure?: jest.Mock, markSenderIdentitiesUnverified?: jest.Mock }
  messageService?: { checkSuppressionBatch: jest.Mock }
  threadRepo?: ReturnType<typeof createRepoMock<MailThreadEntity>>
  firstResponseService?: { recordVerifiedFirstResponse: jest.Mock }
}) {
  const messageRepo = overrides?.messageRepo ?? createRepoMock<MailMessageEntity>()
  const mailboxRepo = createRepoMock<MailMailboxEntity>()
  const senderIdentityRepo = createRepoMock<MailSenderIdentityEntity>()
  const mailboxService = {
    buildSmtpConfig: jest.fn(() => ({
      host: 'smtp.brand.com',
      port: 465,
      tls: true,
      username: 'sales@brand.com',
      passwordPlain: 'secret',
    })),
    recordSyncFailure: jest.fn(() => Promise.resolve(undefined)),
    markSenderIdentitiesUnverified: jest.fn(() => Promise.resolve(undefined)),
    ...(overrides?.mailboxService ?? {}),
  } as unknown as MailMailboxService
  const messageService = {
    checkSuppressionBatch: jest.fn(() => Promise.resolve({ suppressedEmails: [] as string[] })),
    ...(overrides?.messageService ?? {}),
  } as unknown as MailMessageService
  const smtpClient = overrides?.smtpClient ?? { send: jest.fn(() => Promise.resolve({ messageId: '<smtp-default@brand.com>' })) }

  // 默认提供可用物理邮箱（findOne 命中），供发信链路解密与配置读取
  ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
    id: 'mb-1',
    isEnabled: true,
    name: '品牌主邮箱',
    emailAddress: 'sales@brand.com',
    imapHost: 'imap.brand.com',
    imapPort: 993,
    imapTls: true,
    smtpHost: 'smtp.brand.com',
    smtpPort: 465,
    smtpTls: true,
    username: 'sales@brand.com',
    credentialsEncrypted: 'enc-creds',
  })

  const resolvedThreadRepo = overrides?.threadRepo ?? createRepoMock<MailThreadEntity>()
  const resolvedFirstResponse = overrides?.firstResponseService ?? {
    recordVerifiedFirstResponse: jest.fn(() => Promise.resolve({ updated: true, firstResponseAt: new Date(), firstResponseDurationSec: 60 })),
  }
  const attachmentRepo = createRepoMock<MailAttachmentEntity>()
  const storageService = { getObject: jest.fn(() => Promise.resolve(Buffer.from('pdf-bytes'))) }
  const handler = new MailSmtpSendHandler(
    messageRepo as unknown as Repository<MailMessageEntity>,
    resolvedThreadRepo as unknown as Repository<MailThreadEntity>,
    mailboxRepo as unknown as Repository<MailMailboxEntity>,
    senderIdentityRepo as unknown as Repository<MailSenderIdentityEntity>,
    attachmentRepo as unknown as Repository<MailAttachmentEntity>,
    mailboxService,
    messageService,
    smtpClient as MailSmtpClient,
    resolvedFirstResponse as unknown as CrmFirstResponseService,
    storageService as unknown as StorageService,
  )
  return { handler, messageRepo, mailboxRepo, mailboxService, messageService, threadRepo: resolvedThreadRepo, firstResponseService: resolvedFirstResponse }
}

const queuedMessage = {
  id: 'msg-1',
  mailboxId: 'mb-1',
  fromAddress: 'sales@brand.com',
  toAddresses: ['buyer@example.com'],
  ccAddresses: [],
  subject: '报价单',
  bodyHtmlSanitized: '<p>报价</p>',
  bodyText: null,
  inReplyTo: null,
  referencesIds: [],
  deliveryStatus: MAIL_DELIVERY_STATUS.QUEUED,
  routingEvidence: {},
}

describe('品牌发信处理器', () => {
  it('发送前复核发现已撤销/漂移状态应跳过且不调 SMTP', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      ...queuedMessage,
      deliveryStatus: MAIL_DELIVERY_STATUS.CANCELLED,
    })
    const smtpClient = { send: jest.fn() }
    const { handler } = buildHandler({ messageRepo, smtpClient: smtpClient as unknown as MailSmtpClient })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(succeededResult(outcome).skipped).toBe(true)
    expect(smtpClient.send).not.toHaveBeenCalled()
  })

  it('发送前复核命中新增抑制名单应置 CANCELLED 并跳过', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...queuedMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const messageService = {
      checkSuppressionBatch: jest.fn(() => Promise.resolve({ suppressedEmails: ['buyer@example.com'] })),
    }
    const { handler } = buildHandler({ messageRepo, messageService: messageService })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(succeededResult(outcome).suppressed).toBe(true)
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.CANCELLED)
  })

  it('SMTP 250 OK 应置 SMTP_ACCEPTED 并记录发送证据', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...queuedMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const smtpClient = { send: jest.fn(() => Promise.resolve({ messageId: '<smtp-1@brand.com>' })) }
    const { handler } = buildHandler({ messageRepo, smtpClient: smtpClient as unknown as MailSmtpClient })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(succeededResult(outcome).status).toBe('SMTP_ACCEPTED')
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)
    expect(saved.rfcMessageId).toBe('<smtp-1@brand.com>')
    expect(saved.routingEvidence.smtpMessageId).toBe('<smtp-1@brand.com>')
  })

  it('发送中途超时断连应冻结 UNKNOWN 并返回 outcome=unknown 禁止自动重发', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...queuedMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const smtpClient = {
      send: jest.fn(() => Promise.reject(new SmtpUnknownDeliveryError('连接被重置'))),
    }
    const { handler } = buildHandler({ messageRepo, smtpClient: smtpClient as unknown as MailSmtpClient })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(outcome.outcome).toBe('unknown')
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.UNKNOWN)
    expect(saved.routingEvidence.unknownReason).toContain('连接被重置')
  })

  it('明确拒绝（认证失败）应置 FAILED 并联动凭据隔离', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...queuedMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const mailboxService = { recordSyncFailure: jest.fn(() => Promise.resolve(undefined)), markSenderIdentitiesUnverified: jest.fn(() => Promise.resolve(undefined)) }
    const smtpClient = {
      send: jest.fn(() => {
        const err = new Error('535 认证凭据错误') as Error & { code: string }
        err.code = 'EAUTH'
        return Promise.reject(err)
      }),
    }
    const { handler } = buildHandler({
      messageRepo,
      smtpClient: smtpClient as unknown as MailSmtpClient,
      mailboxService,
    })

    await expect(handler.handle(buildTask('msg-1'))).rejects.toThrow('535')
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.FAILED)
    expect(mailboxService.recordSyncFailure).toHaveBeenCalledWith('mb-1', expect.anything(), true)
  })

  it('物理邮箱不存在或停用应置 FAILED 并抛错退避', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    const message = { ...queuedMessage }
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(message)
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const mailboxService = {
      buildSmtpConfig: jest.fn(),
      recordSyncFailure: jest.fn(() => Promise.resolve(undefined)),
      markSenderIdentitiesUnverified: jest.fn(() => Promise.resolve(undefined)),
    }
    const handler = new MailSmtpSendHandler(
      messageRepo as unknown as Repository<MailMessageEntity>,
      createRepoMock() as unknown as Repository<MailThreadEntity>,
      mailboxRepo as unknown as Repository<MailMailboxEntity>,
      createRepoMock() as unknown as Repository<MailSenderIdentityEntity>,
      createRepoMock() as unknown as Repository<MailAttachmentEntity>,
      mailboxService as unknown as MailMailboxService,
      { checkSuppressionBatch: jest.fn(() => Promise.resolve({ suppressedEmails: [] })) } as unknown as MailMessageService,
      { send: jest.fn() } as unknown as MailSmtpClient,
      { recordVerifiedFirstResponse: jest.fn(() => Promise.resolve({ updated: true, firstResponseAt: new Date(), firstResponseDurationSec: 60 })) } as unknown as CrmFirstResponseService,
      { getObject: jest.fn() } as unknown as StorageService,
    )

    await expect(handler.handle(buildTask('msg-1'))).rejects.toThrow('物理邮箱不存在或已停用')
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.deliveryStatus).toBe(MAIL_DELIVERY_STATUS.FAILED)
  })

  it('明确失败(FAILED)的任务重试时应放行继续发信，而非按状态漂移跳过', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      ...queuedMessage,
      deliveryStatus: MAIL_DELIVERY_STATUS.FAILED,
    })
    const saveSpy = jest.spyOn(messageRepo, 'save')
    const smtpClient = { send: jest.fn(() => Promise.resolve({ messageId: '<smtp-retry@brand.com>' })) }
    const { handler } = buildHandler({ messageRepo, smtpClient: smtpClient as unknown as MailSmtpClient })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(succeededResult(outcome).status).toBe('SMTP_ACCEPTED')
    expect(smtpClient.send).toHaveBeenCalledTimes(1)
    expect(saveSpy.mock.calls[0]?.[0].deliveryStatus).toBe(MAIL_DELIVERY_STATUS.SMTP_ACCEPTED)
  })

  it('SMTP 接受后应回调 CRM 首复并携带商机关联与邮件证据', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ ...queuedMessage })
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'thread-1',
      opportunityId: 'opp-1',
    })
    const firstResponseService = {
      recordVerifiedFirstResponse: jest.fn(() => Promise.resolve({ updated: true, firstResponseAt: new Date(), firstResponseDurationSec: 60 })),
    }
    const { handler } = buildHandler({ messageRepo, threadRepo, firstResponseService })

    await handler.handle(buildTask('msg-1'))

    expect(firstResponseService.recordVerifiedFirstResponse).toHaveBeenCalledWith(expect.objectContaining({
      opportunityId: 'opp-1',
      evidenceType: 'SMTP_ACCEPTED',
      mailMessageId: 'msg-1',
    }))
  })

  it('线程未关联商机时首复回写应静默跳过，不影响发信结果', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ ...queuedMessage })
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'thread-1', opportunityId: null })
    const firstResponseService = {
      recordVerifiedFirstResponse: jest.fn(() => Promise.resolve({ updated: false, firstResponseAt: null, firstResponseDurationSec: null })),
    }
    const { handler } = buildHandler({ messageRepo, threadRepo, firstResponseService })

    const outcome = await handler.handle(buildTask('msg-1'))

    expect(succeededResult(outcome).status).toBe('SMTP_ACCEPTED')
    expect(firstResponseService.recordVerifiedFirstResponse).not.toHaveBeenCalled()
  })

  it('首复回写失败不应阻断发信主流程', async () => {
    const messageRepo = createRepoMock<MailMessageEntity>()
    ;(messageRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ ...queuedMessage })
    const threadRepo = createRepoMock<MailThreadEntity>()
    ;(threadRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'thread-1', opportunityId: 'opp-1' })
    const firstResponseService = {
      recordVerifiedFirstResponse: jest.fn(() => Promise.reject(new Error('crm down'))),
    }
    const { handler } = buildHandler({ messageRepo, threadRepo, firstResponseService })

    const outcome = await handler.handle(buildTask('msg-1'))
    expect(succeededResult(outcome).status).toBe('SMTP_ACCEPTED')
  })
})
