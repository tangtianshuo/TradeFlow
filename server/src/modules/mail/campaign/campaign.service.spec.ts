import { describe, expect, it, jest } from '@jest/globals'
import { createHmac } from 'node:crypto'
import type { Repository } from 'typeorm'

import { MailCampaignService } from './campaign.service'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { MailCampaignRecipientEntity } from '../entities/mail-campaign-recipient.entity'
import { MailCampaignSendEntity } from '../entities/mail-campaign-send.entity'
import { MailEspChannelEntity } from '../entities/mail-esp-channel.entity'
import { MailEspWebhookEventEntity } from '../entities/mail-esp-webhook-event.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import {
  MAIL_CAMPAIGN_RECIPIENT_STATUS,
  MAIL_CAMPAIGN_STATUS,
  MAIL_OUTBOX_TASKS,
} from '../mail.constants'
import type { MailCampaignCreateDto } from './dto/campaign.dto'

type RepoMock<T extends object> = ReturnType<typeof createRepoMock<T>>

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
    update: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    increment: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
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
    manager: { getRepository: jest.fn(() => createRepoMock()) },
  }
}

const scopeGrant = {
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
  espChannelRepo?: RepoMock<MailEspChannelEntity>
  campaignRepo?: RepoMock<MailCampaignSendEntity>
  suppressionRepo?: RepoMock<MailSuppressionListEntity>
  recipientRepo?: RepoMock<MailCampaignRecipientEntity>
  outboxService?: { enqueue: jest.Mock, cancelTask: jest.Mock }
  webhookEventRepo?: RepoMock<MailEspWebhookEventEntity>
  outboxTaskRepo?: RepoMock<OutboxTaskEntity>
}) {
  const credentialsCryptoService = new CredentialsCryptoService({ get: () => '' } as never)
  const espChannelRepo = overrides?.espChannelRepo ?? createRepoMock<MailEspChannelEntity>()
  const campaignRepo = overrides?.campaignRepo ?? createRepoMock<MailCampaignSendEntity>()
  const recipientRepo = overrides?.recipientRepo ?? createRepoMock<MailCampaignRecipientEntity>()
  const suppressionRepo = overrides?.suppressionRepo ?? createRepoMock<MailSuppressionListEntity>()
  const webhookEventRepo = overrides?.webhookEventRepo ?? createRepoMock<MailEspWebhookEventEntity>()
  const outboxTaskRepo = overrides?.outboxTaskRepo ?? createRepoMock<OutboxTaskEntity>()
  const outboxService = overrides?.outboxService ?? {
    enqueue: jest.fn((input: { idempotencyKey: string }) =>
      Promise.resolve({ task: { id: `task-${input.idempotencyKey}` }, deduplicated: false })),
    cancelTask: jest.fn(() => Promise.resolve(true)),
  }

  const dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => Promise<unknown>) => {
      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === MailCampaignSendEntity)
            return campaignRepo
          if (entity === MailCampaignRecipientEntity)
            return recipientRepo
          if (entity === MailEspWebhookEventEntity)
            return webhookEventRepo
          if (entity === MailSuppressionListEntity)
            return suppressionRepo
          if (entity === MailEspChannelEntity)
            return espChannelRepo
          return createRepoMock()
        },
      }
      return cb(manager)
    }),
  }

  const service = new MailCampaignService(
    espChannelRepo as unknown as Repository<MailEspChannelEntity>,
    campaignRepo as unknown as Repository<MailCampaignSendEntity>,
    recipientRepo as unknown as Repository<MailCampaignRecipientEntity>,
    suppressionRepo as unknown as Repository<MailSuppressionListEntity>,
    webhookEventRepo as unknown as Repository<MailEspWebhookEventEntity>,
    outboxTaskRepo as unknown as Repository<OutboxTaskEntity>,
    createRepoMock<CmsSiteEntity>() as unknown as Repository<CmsSiteEntity>,
    credentialsCryptoService,
    outboxService as unknown as OutboxService,
    scopeGrant as unknown as SiteScopeService,
    dataSource as never,
  )

  return {
    service,
    espChannelRepo,
    campaignRepo,
    recipientRepo,
    suppressionRepo,
    webhookEventRepo,
    outboxTaskRepo,
    outboxService,
    credentialsCryptoService,
  }
}

function buildCreateDto(overrides?: Partial<MailCampaignCreateDto>): MailCampaignCreateDto {
  return {
    espChannelId: 'channel-1',
    siteId: 'site-1',
    subject: '圣诞大促',
    templateHtml: '<p>折扣啦</p>',
    recipientEmails: ['Buyer1@Example.com', 'buyer1@example.com', 'buyer2@example.com'],
    ...overrides,
  }
}

describe('授权群发批次创建', () => {
  it('ESP 通道不存在时应拒绝创建', async () => {
    const espChannelRepo = createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ espChannelRepo })

    await expect(service.createCampaign(buildCreateDto(), 'user-1')).rejects.toThrow('独立群发通道不存在')
  })

  it('ESP 通道停用时应拒绝创建', async () => {
    const espChannelRepo = createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'channel-1', isEnabled: false })
    const { service } = buildService({ espChannelRepo })

    await expect(service.createCampaign(buildCreateDto(), 'user-1')).rejects.toThrow()
  })

  it('收件人清单为空时应拒绝创建', async () => {
    const espChannelRepo = createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'channel-1', isEnabled: true })
    const { service } = buildService({ espChannelRepo })

    await expect(service.createCampaign(buildCreateDto({ recipientEmails: [] }), 'user-1')).rejects.toThrow('群发收件人清单不能为空')
  })

  it('创建时应规范化去重地址、过滤抑制名单并为命中者记抑制跳过', async () => {
    const espChannelRepo = createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'channel-1',
      name: 'SendGrid 通道',
      providerCode: 'sendgrid',
      sendingDomain: 'news.brand.com',
      isEnabled: true,
    })
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([{ email: 'buyer1@example.com' }])
    const recipientRepo = createRepoMock<MailCampaignRecipientEntity>()
    const { service, outboxService, campaignRepo } = buildService({ espChannelRepo, suppressionRepo, recipientRepo })

    const vo = await service.createCampaign(buildCreateDto(), 'user-1')

    // 清单去重后共 2 人，其中 1 人抑制
    expect(vo.totalCount).toBe(2)
    expect(vo.suppressedCount).toBe(1)
    expect(vo.status).toBe(MAIL_CAMPAIGN_STATUS.QUEUED)

    const recipientCreations = (recipientRepo.create).mock.calls
      .map(call => call[0] as MailCampaignRecipientEntity)
    const suppressedRecipient = recipientCreations.find(item => item.email === 'buyer1@example.com')
    const normalRecipient = recipientCreations.find(item => item.email === 'buyer2@example.com')
    expect(suppressedRecipient?.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.SKIPPED_SUPPRESSED)
    expect(normalRecipient?.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING)

    // 抑制者不入队，仅未抑制者入队
    const enqueues = (outboxService.enqueue).mock.calls
      .map(call => call[0] as { taskType: string, idempotencyKey: string, connectionKey: string, isOutbound: boolean })
    expect(enqueues).toHaveLength(1)
    expect(enqueues[0]?.taskType).toBe(MAIL_OUTBOX_TASKS.ESP_BATCH_SEND)
    expect(enqueues[0]?.connectionKey).toBe('esp:channel-1')
    expect(enqueues[0]?.isOutbound).toBe(true)
    expect(enqueues[0]?.idempotencyKey).toContain('mail:esp:')
    void campaignRepo
  })
})

describe('群发批次取消', () => {
  it('排队中的批次允许取消并关闭未发收件人', async () => {
    const campaignRepo = createRepoMock<MailCampaignSendEntity>()
    const campaign = { id: 'send-1', status: MAIL_CAMPAIGN_STATUS.QUEUED }
    ;(campaignRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(campaign)
    const recipientRepo = createRepoMock<MailCampaignRecipientEntity>()
    ;(recipientRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([
      { id: 'r-1', status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING },
      { id: 'r-2', status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING },
    ])
    const outboxTaskRepo = createRepoMock<OutboxTaskEntity>()
    ;(outboxTaskRepo.find as ReturnType<typeof jest.fn>).mockResolvedValue([
      { id: 'task-r-1', idempotencyKey: 'mail:esp:send-1:r-1' },
    ])
    const { service, outboxService } = buildService({ campaignRepo, recipientRepo, outboxTaskRepo })

    await service.cancelCampaign('send-1', 'user-1')

    expect(campaign.status).toBe(MAIL_CAMPAIGN_STATUS.CANCELLED)
    expect(recipientRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ sendId: 'send-1', status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING }),
      expect.objectContaining({ status: MAIL_CAMPAIGN_RECIPIENT_STATUS.CANCELLED }),
    )
    expect(outboxService.cancelTask).toHaveBeenCalledWith('task-r-1', expect.anything())
  })

  it('已开始投递的批次取消应拒绝', async () => {
    const campaignRepo = createRepoMock<MailCampaignSendEntity>()
    ;(campaignRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'send-1',
      status: MAIL_CAMPAIGN_STATUS.SENDING,
    })
    const { service } = buildService({ campaignRepo })

    await expect(service.cancelCampaign('send-1', 'user-1')).rejects.toThrow('群发批次已开始投递，无法取消')
  })
})

describe('抑制名单维护', () => {
  it('新增已存在的邮箱应更新原因而非重复落库', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    const existing = { id: 's-1', email: 'a@b.com', reasonType: 1, sourceDetail: null, suppressedAt: new Date(), createTime: new Date(), updateTime: new Date() }
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const { service } = buildService({ suppressionRepo })

    const vo = await service.createSuppression({ email: 'A@B.com', reasonType: 3, sourceDetail: '手工加入' }, 'user-1')

    expect(vo.reasonType).toBe(3)
    expect(existing.sourceDetail).toBe('手工加入')
  })

  it('移除不存在的抑制记录应抛业务错误', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ suppressionRepo })

    await expect(service.deleteSuppression('missing', 'user-1')).rejects.toThrow('抑制名单记录不存在')
  })
})

describe('ESP Webhook 回调', () => {
  const channel = {
    id: 'channel-1',
    providerCode: 'sendgrid',
    isEnabled: true,
    webhookSecretEncrypted: 'encrypted-secret',
  } as MailEspChannelEntity

  function sign(payload: string, secret: string): string {
    return createHmac('sha256', secret).update(payload, 'utf8').digest('hex')
  }

  function buildWebhookService(overrides?: {
    webhookEventRepo?: RepoMock<MailEspWebhookEventEntity>
    recipientRepo?: RepoMock<MailCampaignRecipientEntity>
    suppressionRepo?: RepoMock<MailSuppressionListEntity>
    espChannelRepo?: RepoMock<MailEspChannelEntity>
  }) {
    const espChannelRepo = overrides?.espChannelRepo ?? createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(channel)
    const webhookEventRepo = overrides?.webhookEventRepo ?? createRepoMock<MailEspWebhookEventEntity>()
    const result = buildService({ espChannelRepo, webhookEventRepo, ...overrides })
    // 统一桩掉解密：channel 密文占位无法通过真实 AES 解密
    jest.spyOn(result.credentialsCryptoService, 'decrypt').mockReturnValue('whsec-real')
    return result
  }

  it('验签失败应返回 401 业务错误', async () => {
    const { service } = buildWebhookService()

    await expect(service.handleEspWebhook({
      provider: 'sendgrid',
      body: { event: 'DELIVERED', email: 'a@b.com' },
      signature: 'bad-signature',
      timestamp: Date.now(),
    })).rejects.toThrow('群发回调签名验证失败')
  })

  it('提供商通道不存在应按验签失败拒绝（防枚举）', async () => {
    const espChannelRepo = createRepoMock<MailEspChannelEntity>()
    ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service } = buildService({ espChannelRepo })

    await expect(service.handleEspWebhook({
      provider: 'unknown-esp',
      body: { event: 'DELIVERED', email: 'a@b.com' },
      signature: 'whatever',
      timestamp: Date.now(),
    })).rejects.toThrow('群发回调签名验证失败')
  })

  it('合法签名应幂等落事件流：同一事件 ID 重复回调仅处理一次', async () => {
    const webhookEventRepo = createRepoMock<MailEspWebhookEventEntity>()
    const findOneMock = webhookEventRepo.findOne
    findOneMock.mockResolvedValue(null)
    const { service, credentialsCryptoService } = buildWebhookService({ webhookEventRepo })

    // 与加密回环一致：解密桩直接用真实服务还原（channel 存密文占位）
    jest.spyOn(credentialsCryptoService, 'decrypt').mockReturnValue('whsec-real')
    const ts = Date.now()
    const body = { event: 'DELIVERED', email: 'a@b.com', event_id: 'evt-1', timestamp: ts }
    const payloadString = JSON.stringify(body)

    const first = await service.handleEspWebhook({
      provider: 'sendgrid',
      body,
      signature: sign(payloadString, 'whsec-real'),
      timestamp: ts,
    })
    expect(first.received).toBe(true)

    // 第二次回调：事件已存在 → duplicate
    findOneMock.mockResolvedValue({ id: 'evt-row' } as unknown as MailEspWebhookEventEntity)
    const second = await service.handleEspWebhook({
      provider: 'sendgrid',
      body,
      signature: sign(payloadString, 'whsec-real'),
      timestamp: ts,
    })
    expect(second.received).toBe(true)
    expect(second.duplicate).toBe(true)
  })

  it('退订事件应实时写入全局抑制名单', async () => {
    const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
    ;(suppressionRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const saveSpy = jest.spyOn(suppressionRepo, 'save')
    const { service, credentialsCryptoService } = buildWebhookService({ suppressionRepo })
    jest.spyOn(credentialsCryptoService, 'decrypt').mockReturnValue('whsec-real')

    const ts = Date.now()
    const body = { event: 'UNSUBSCRIBE', email: 'buyer@example.com', event_id: 'evt-2' }
    await service.handleEspWebhook({
      provider: 'sendgrid',
      body,
      signature: sign(JSON.stringify(body), 'whsec-real'),
      timestamp: ts,
    })

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.email).toBe('buyer@example.com')
    expect(saved.reasonType).toBe(1)
  })

  it('硬退信事件应投影收件人状态并累计批次退信计数', async () => {
    const recipientRepo = createRepoMock<MailCampaignRecipientEntity>()
    const recipient = {
      id: 'r-1',
      sendId: 'send-1',
      email: 'buyer@example.com',
      status: MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP,
      espMessageId: 'esp-1',
    }
    ;(recipientRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(recipient)
    const webhookEventRepo = createRepoMock<MailEspWebhookEventEntity>()
    ;(webhookEventRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)

    const { service, campaignRepo, credentialsCryptoService } = buildWebhookService({ recipientRepo, webhookEventRepo })
    const incrementSpy = jest.spyOn(campaignRepo, 'increment')
    jest.spyOn(credentialsCryptoService, 'decrypt').mockReturnValue('whsec-real')

    const ts = Date.now()
    const body = { event: 'HARD_BOUNCE', email: 'buyer@example.com', event_id: 'evt-3', message_id: 'esp-1' }
    await service.handleEspWebhook({
      provider: 'sendgrid',
      body,
      signature: sign(JSON.stringify(body), 'whsec-real'),
      timestamp: ts,
    })

    expect(recipient.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
    expect(incrementSpy).toHaveBeenCalledWith({ id: 'send-1' }, 'bouncedCount', 1)
  })

  it('乱序回调（先退信后迟到送达）不应回退终态', async () => {
    const recipientRepo = createRepoMock<MailCampaignRecipientEntity>()
    const recipient = {
      id: 'r-1',
      sendId: 'send-1',
      email: 'buyer@example.com',
      status: MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED,
      espMessageId: 'esp-1',
    }
    ;(recipientRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(recipient)
    const webhookEventRepo = createRepoMock<MailEspWebhookEventEntity>()
    ;(webhookEventRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const { service, credentialsCryptoService } = buildWebhookService({ recipientRepo, webhookEventRepo })
    jest.spyOn(credentialsCryptoService, 'decrypt').mockReturnValue('whsec-real')

    const ts = Date.now()
    const body = { event: 'PROCESSED', email: 'buyer@example.com', event_id: 'evt-4', message_id: 'esp-1' }
    await service.handleEspWebhook({
      provider: 'sendgrid',
      body,
      signature: sign(JSON.stringify(body), 'whsec-real'),
      timestamp: ts,
    })

    expect(recipient.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
  })
})
