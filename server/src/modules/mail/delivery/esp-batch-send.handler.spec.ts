import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { MailCampaignRecipientEntity } from '../entities/mail-campaign-recipient.entity'
import { MailCampaignSendEntity } from '../entities/mail-campaign-send.entity'
import { MailEspChannelEntity } from '../entities/mail-esp-channel.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MAIL_CAMPAIGN_RECIPIENT_STATUS, MAIL_CAMPAIGN_STATUS } from '../mail.constants'
import { MailEspBatchSendHandler } from './esp-batch-send.handler'
import type { MailEspClient } from '../transport/mail-clients'

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
    update: jest.fn(),
    increment: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    manager: { getRepository: jest.fn(() => createRepoMock()) },
  }
}

function buildTask(sendId: string, recipientId: string): OutboxTaskEntity {
  return { id: 'task-1', payload: { sendId, recipientId } } as unknown as OutboxTaskEntity
}

/** 收窄 OutboxTaskOutcome：仅 succeeded 分支返回 result（缺失时为空对象） */
function succeededResult(
  outcome: Awaited<ReturnType<MailEspBatchSendHandler['handle']>>,
): Record<string, unknown> {
  return outcome.outcome === 'succeeded' ? (outcome.result ?? {}) : {}
}

function buildHandler(overrides?: {
  campaign?: Partial<MailCampaignSendEntity>
  recipient?: Partial<MailCampaignRecipientEntity>
  suppressed?: Partial<MailSuppressionListEntity> | null
  earlyEvents?: string[]
  espClient?: Partial<MailEspClient>
}) {
  const campaignRepo = createRepoMock<MailCampaignSendEntity>()
  const campaign = {
    id: 'send-1',
    espChannelId: 'channel-1',
    subject: '群发主题',
    templateHtml: '<p>促销</p>',
    status: MAIL_CAMPAIGN_STATUS.QUEUED,
    ...overrides?.campaign,
  }
  ;(campaignRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(campaign)

  const recipientRepo = createRepoMock<MailCampaignRecipientEntity>()
  Object.assign(campaignRepo.manager, { transaction: (run: (manager: unknown) => unknown) => run({
    getRepository: (entity: unknown) => entity === MailCampaignSendEntity
      ? campaignRepo
      : {
          ...recipientRepo, find: () => Promise.resolve((overrides?.earlyEvents ?? []).map(eventType => ({ eventType }))), findOne: () => Promise.resolve({ ...recipient, espMessageId: null }),
        },
  }) })
  const recipient = {
    id: 'r-1',
    sendId: 'send-1',
    email: 'buyer@example.com',
    status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING,
    espMessageId: null,
    ...overrides?.recipient,
  }
  ;(recipientRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(recipient)

  const espChannelRepo = createRepoMock<MailEspChannelEntity>()
  ;(espChannelRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
    id: 'channel-1',
    providerCode: 'sendgrid',
    isEnabled: true,
    sendingDomain: 'news.brand.com',
    fromEmail: 'news@brand.com',
    replyToEmail: 'sales@brand.com',
    apiKeyEncrypted: 'enc-key',
  })

  const suppressionRepo = createRepoMock<MailSuppressionListEntity>()
  ;(suppressionRepo.findOne as unknown as { mockResolvedValue: (value: unknown) => unknown }).mockResolvedValue(overrides?.suppressed
    ? {
        email: 'buyer@example.com',
        reasonType: 1,
        ...overrides?.suppressed,
      }
    : null)

  const espClient = overrides?.espClient ?? {}

  const handler = new MailEspBatchSendHandler(
    campaignRepo as unknown as Repository<MailCampaignSendEntity>,
    recipientRepo as unknown as Repository<MailCampaignRecipientEntity>,
    espChannelRepo as unknown as Repository<MailEspChannelEntity>,
    suppressionRepo as unknown as Repository<MailSuppressionListEntity>,
    {
      decrypt: jest.fn(() => 'plain-api-key'),
    } as unknown as CredentialsCryptoService,
    espClient as MailEspClient,
  )

  return { handler, campaignRepo, recipientRepo, suppressionRepo, campaign, recipient, espClient }
}

describe('群发逐收件人投递处理器', () => {
  it('发送响应前已收到的回执按优先级补投影，退信只累计一次', async () => {
    const { handler, recipient, campaignRepo } = buildHandler({
      espClient: { send: jest.fn(() => Promise.resolve({ espMessageId: 'esp-1' })) },
      earlyEvents: ['DELIVERED', 'HARD_BOUNCE', 'HARD_BOUNCE', 'PROCESSED'],
    })
    await handler.handle(buildTask('send-1', 'r-1'))
    expect(recipient.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED)
    expect(campaignRepo.increment.mock.calls.filter(args => (args as unknown[])[1] === 'bouncedCount')).toHaveLength(1)
  })

  it('批次已取消时应跳过不再投递', async () => {
    const espClient = { send: jest.fn() }
    const { handler } = buildHandler({
      campaign: { status: MAIL_CAMPAIGN_STATUS.CANCELLED },
      espClient: espClient as unknown as Partial<MailEspClient>,
    })

    const outcome = await handler.handle(buildTask('send-1', 'r-1'))

    expect(succeededResult(outcome).skipped).toBe(true)
    expect(espClient.send).not.toHaveBeenCalled()
  })

  it('收件人状态漂移（非待发）应复核拦截', async () => {
    const { handler } = buildHandler({
      recipient: { status: MAIL_CAMPAIGN_RECIPIENT_STATUS.CANCELLED },
    })

    const outcome = await handler.handle(buildTask('send-1', 'r-1'))
    expect(succeededResult(outcome).skipped).toBe(true)
  })

  it('发送前一刻命中新增抑制名单应置 SKIPPED_SUPPRESSED 并累计批次抑制计数', async () => {
    const { handler, recipient, campaignRepo } = buildHandler({
      suppressed: { email: 'buyer@example.com', reasonType: 1 },
    })

    const outcome = await handler.handle(buildTask('send-1', 'r-1'))

    expect(succeededResult(outcome).suppressed).toBe(true)
    expect(recipient.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.SKIPPED_SUPPRESSED)
    expect(campaignRepo.increment).toHaveBeenCalledWith({ id: 'send-1' }, 'suppressedCount', 1)
  })

  it('ESP 投递成功应置 SENT_TO_ESP、记录 espMessageId 并累计发送计数', async () => {
    const espClient = {
      send: jest.fn(() => Promise.resolve({ espMessageId: `esp-msg-1` })),
    }
    const { handler, recipient, campaignRepo, campaign } = buildHandler({
      espClient: espClient as unknown as Partial<MailEspClient>,
    })

    const outcome = await handler.handle(buildTask('send-1', 'r-1'))

    expect(succeededResult(outcome).sent).toBe(true)
    expect(recipient.status).toBe(MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP)
    expect(recipient.espMessageId).toBe('esp-msg-1')
    expect(campaignRepo.increment).toHaveBeenCalledWith({ id: 'send-1' }, 'sentCount', 1)
    // 单收件人批次：首个任务先置 SENDING，tryComplete 收尾后为 COMPLETED
    expect(campaign.status).toBe(MAIL_CAMPAIGN_STATUS.COMPLETED)
    expect(espClient.send).toHaveBeenCalledWith(expect.objectContaining({
      providerCode: 'sendgrid',
      toEmail: 'buyer@example.com',
      customId: 'mail:esp:send-1:r-1',
    }))
  })

  it('全部收件人到达终态后应将投递中批次置为已完成', async () => {
    const espClient = { send: jest.fn(() => Promise.resolve({ espMessageId: `esp-msg-2` })) }
    const { handler, campaign, campaignRepo } = buildHandler({
      espClient: espClient as unknown as Partial<MailEspClient>,
    })
    // count 返回 0 表示无待完成收件人
    ;(campaignRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(campaign)

    await handler.handle(buildTask('send-1', 'r-1'))

    expect(campaign.status).toBe(MAIL_CAMPAIGN_STATUS.COMPLETED)
  })

  it('解密后的 API Key 不应出现在投递结果中', async () => {
    const espClient = { send: jest.fn(() => Promise.resolve({ espMessageId: `esp-msg-3` })) }
    const { handler } = buildHandler({ espClient: espClient as unknown as Partial<MailEspClient> })

    const outcome = await handler.handle(buildTask('send-1', 'r-1'))
    expect(JSON.stringify(outcome)).not.toContain('plain-api-key')
  })
})
