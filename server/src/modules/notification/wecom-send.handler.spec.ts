import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { Repository } from 'typeorm'

import { NotificationDeliveryLogEntity } from './entities/notification-delivery-log.entity'
import { NotificationWecomConfigEntity } from './entities/notification-wecom-config.entity'
import { NotificationWecomUserMapEntity } from './entities/notification-wecom-user-map.entity'
import { NotificationTargetVerifierRegistry } from './notification-target-verifier.registry'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_DELIVERY_STATUS,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_WECOM_HEALTH_STATUS,
} from './notification.constants'
import {
  HttpWeComClient,
  type WeComClient,
  type WeComSendResult,
  type WeComTextCardInput,
} from './wecom-client.interface'
import { NotificationWecomSendHandler } from './wecom-send.handler'
import { CredentialsCryptoService } from '../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import type { UserEntity } from '../system/entities/user.entity'

describe('NotificationWecomSendHandler', () => {
  const originalFetch = globalThis.fetch
  let cryptoService: CredentialsCryptoService
  let verifierRegistry: NotificationTargetVerifierRegistry
  let handler: NotificationWecomSendHandler

  let userStore: UserEntity[]
  let configStore: NotificationWecomConfigEntity[]
  let userMapStore: NotificationWecomUserMapEntity[]
  let deliveryLogStore: NotificationDeliveryLogEntity[]
  let sendTextCardMock: jest.Mock<(input: WeComTextCardInput) => Promise<WeComSendResult>>
  let seq: number

  const baseUserId = '00000000-0000-4000-8000-000000000101'
  const baseBizId = '00000000-0000-4000-8000-000000000801'
  const baseInappId = '00000000-0000-4000-8000-000000000901'

  const buildTask = (payloadOverride: Record<string, unknown> = {}): OutboxTaskEntity =>
    ({
      id: 'outbox-task-1',
      idempotencyKey: `notify:wecom:INQUIRY_ASSIGNED:${baseBizId}:${baseUserId}:default`,
      payload: {
        inappMessageId: baseInappId,
        recipientUserId: baseUserId,
        eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED,
        bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
        bizId: baseBizId,
        title: '【待接单提醒】INQ-20261211-0042',
        summary: '来源站点：Brand-A · 事项：新询盘待接单',
        deepLinkPath: `/crm/inquiries/${baseBizId}`,
        // 即使历史或调用方附加了敏感字段在 verifierContext 中，也不得出现在企微发送内容内
        verifierContext: {
          customerPhone: '+1-555-0199',
          customerEmail: 'buyer@secret-client.com',
          quoteAmount: 98500,
        },
        ...payloadOverride,
      },
    }) as unknown as OutboxTaskEntity

  beforeEach(() => {
    seq = 1
    const configService = {
      get: jest.fn((key: string) => (key === 'env' ? 'test' : undefined)),
    } as unknown as ConfigService
    cryptoService = new CredentialsCryptoService(configService)
    verifierRegistry = new NotificationTargetVerifierRegistry()

    userStore = [
      {
        id: baseUserId,
        username: 'sales_a',
        nickname: '业务员A',
        status: true,
      } as UserEntity,
    ]
    configStore = [
      {
        id: 'cfg-1',
        name: '企微通道',
        corpId: 'ww-corp-1',
        agentId: '1000002',
        secretEncrypted: cryptoService.encrypt('plain-secret-abc'),
        adminBaseUrl: 'https://admin.tradeflow.com/',
        isEnabled: true,
        healthStatus: NOTIFICATION_WECOM_HEALTH_STATUS.PENDING,
        lastError: null,
      } as NotificationWecomConfigEntity,
    ]
    userMapStore = [
      {
        id: 'map-1',
        userId: baseUserId,
        wecomUserId: 'zhangsan',
        verifyStatus: 0,
        lastVerifiedAt: null,
      } as NotificationWecomUserMapEntity,
    ]
    deliveryLogStore = []

    sendTextCardMock = jest.fn(() =>
      Promise.resolve({ errcode: 0, errmsg: 'ok', msgid: 'wx-sent-1' }),
    )

    const userRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(userStore.find(u => u.id === where.id) ?? null),
      ),
    } as unknown as Repository<UserEntity>

    const configRepo = {
      findOne: jest.fn(() => Promise.resolve(configStore[0] ?? null)),
      save: jest.fn((entity: NotificationWecomConfigEntity) => Promise.resolve(entity)),
    } as unknown as Repository<NotificationWecomConfigEntity>

    const userMapRepo = {
      findOne: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(userMapStore.find(m => m.userId === where.userId) ?? null),
      ),
      save: jest.fn((entity: NotificationWecomUserMapEntity) => Promise.resolve(entity)),
    } as unknown as Repository<NotificationWecomUserMapEntity>

    const deliveryLogRepo = {
      create: jest.fn((data: Partial<NotificationDeliveryLogEntity>) =>
        ({ ...data }) as NotificationDeliveryLogEntity,
      ),
      save: jest.fn((entity: NotificationDeliveryLogEntity) => {
        if (!entity.id) {
          entity.id = `log-${++seq}`
          deliveryLogStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<NotificationDeliveryLogEntity>

    const wecomClient: WeComClient = {
      sendTextCard: sendTextCardMock,
    }

    handler = new NotificationWecomSendHandler(
      userRepo,
      configRepo,
      userMapRepo,
      deliveryLogRepo,
      verifierRegistry,
      cryptoService,
      wecomClient,
    )
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    jest.restoreAllMocks()
  })

  it('目标接收人已停用或不存在时应记录 SKIPPED 并返回 succeeded，且不得调用企微发送接口', async () => {
    userStore[0].status = false

    const outcome = await handler.handle(buildTask())

    expect(outcome.outcome).toBe('succeeded')
    expect(sendTextCardMock).not.toHaveBeenCalled()
    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.SKIPPED)
    expect(deliveryLogStore[0].errorMessage).toContain('停用')
  })

  it('发送前二次校验返回 shouldSend=false（如询盘已接单或改派）时应记录 SKIPPED 并结束任务', async () => {
    verifierRegistry.register(NOTIFICATION_BIZ_TYPES.CRM_INQUIRY, () => ({
      shouldSend: false,
      reason: '询盘已被其他销售接单或已改派',
    }))

    const outcome = await handler.handle(buildTask())

    expect(outcome.outcome).toBe('succeeded')
    expect(sendTextCardMock).not.toHaveBeenCalled()
    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.SKIPPED)
    expect(deliveryLogStore[0].errorMessage).toContain('接单或已改派')
  })

  it('员工未映射企微 UserID 或渠道已停用时应记录 UNMAPPED 并返回 succeeded，不重试阻断', async () => {
    userMapStore = []
    const outcomeUnmapped = await handler.handle(buildTask())

    expect(outcomeUnmapped.outcome).toBe('succeeded')
    expect(sendTextCardMock).not.toHaveBeenCalled()
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.UNMAPPED)

    // 渠道停用场景
    userMapStore = [
      {
        id: 'map-1',
        userId: baseUserId,
        wecomUserId: 'zhangsan',
        verifyStatus: 0,
        lastVerifiedAt: null,
      } as NotificationWecomUserMapEntity,
    ]
    configStore[0].isEnabled = false
    const outcomeDisabled = await handler.handle(buildTask())

    expect(outcomeDisabled.outcome).toBe('succeeded')
    expect(sendTextCardMock).not.toHaveBeenCalled()
    expect(deliveryLogStore[1].status).toBe(NOTIFICATION_DELIVERY_STATUS.UNMAPPED)
    expect(deliveryLogStore[1].errorMessage).toContain('停用')
  })

  it('二次校验通过后应发送脱敏文本卡片与受控深链（不含敏感字段）并写入 SENT 日志', async () => {
    verifierRegistry.register(NOTIFICATION_BIZ_TYPES.CRM_INQUIRY, () => ({
      shouldSend: true,
    }))

    const outcome = await handler.handle(buildTask())

    expect(outcome.outcome).toBe('succeeded')
    expect(sendTextCardMock).toHaveBeenCalledTimes(1)

    const sentPayload = sendTextCardMock.mock.calls[0][0]
    expect(sentPayload.toUser).toBe('zhangsan')
    expect(sentPayload.title).toBe('【待接单提醒】INQ-20261211-0042')
    expect(sentPayload.description).toBe('来源站点：Brand-A · 事项：新询盘待接单')
    expect(sentPayload.url).toBe(`https://admin.tradeflow.com/#/crm/inquiries/${baseBizId}?from=wecom`)

    const serialized = JSON.stringify(sentPayload)
    expect(serialized).not.toContain('buyer@secret-client.com')
    expect(serialized).not.toContain('+1-555-0199')
    expect(serialized).not.toContain('98500')

    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.SENT)
    expect(deliveryLogStore[0].sentAt).toBeInstanceOf(Date)
  })

  it('企微返回发送失败时应记录 FAILED 日志并抛出异常交由 Outbox 退避重试或转入 DEAD', async () => {
    sendTextCardMock.mockResolvedValueOnce({
      errcode: 60020,
      errmsg: 'not allow to access from your ip',
    })

    await expect(handler.handle(buildTask())).rejects.toThrow('60020')

    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.FAILED)
    expect(deliveryLogStore[0].errorCode).toBe('60020')
    expect(configStore[0].healthStatus).toBe(NOTIFICATION_WECOM_HEALTH_STATUS.ERROR)
  })

  it('HttpWeComClient 应缓存 access_token 并在遇到 token 失效错误码时自动刷新重试', async () => {
    const client = new HttpWeComClient()
    const fetchMock = jest.fn<typeof fetch>()
    globalThis.fetch = fetchMock

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ errcode: 0, errmsg: 'ok', access_token: 'tok-1', expires_in: 7200 }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ errcode: 42001, errmsg: 'access_token expired' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ errcode: 0, errmsg: 'ok', access_token: 'tok-2', expires_in: 7200 }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ errcode: 0, errmsg: 'ok', msgid: 'wx-retried-1' }),
      } as Response)

    const res = await client.sendTextCard({
      corpId: 'ww-corp-1',
      agentId: '1000002',
      secretPlain: 'sec-1',
      toUser: 'zhangsan',
      title: '测试标题',
      description: '测试摘要',
      url: 'https://admin.tradeflow.com/#/notification/inapp?from=wecom',
    })

    expect(res.errcode).toBe(0)
    expect(res.msgid).toBe('wx-retried-1')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
