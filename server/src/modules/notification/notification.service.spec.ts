import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { NotificationDeliveryLogEntity } from './entities/notification-delivery-log.entity'
import { NotificationInappMessageEntity } from './entities/notification-inapp-message.entity'
import { NotificationWecomConfigEntity } from './entities/notification-wecom-config.entity'
import { NotificationWecomUserMapEntity } from './entities/notification-wecom-user-map.entity'
import { NotificationErrorCode } from './error-codes'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_DELIVERY_STATUS,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_OUTBOX_TASKS,
  NOTIFICATION_WECOM_CONNECTION_KEY_DEFAULT,
  NOTIFICATION_WECOM_HEALTH_STATUS,
  NOTIFICATION_WECOM_VERIFY_STATUS,
} from './notification.constants'
import { NotificationService } from './notification.service'
import type { WeComClient, WeComSendResult, WeComTextCardInput } from './wecom-client.interface'
import { CredentialsCryptoService } from '../../common/crypto/credentials-crypto.service'
import { BusinessError } from '../../common/exceptions/business-error'
import type { OutboxService } from '../../worker/outbox.service'
import type { UserEntity } from '../system/entities/user.entity'

describe('NotificationService', () => {
  let service: NotificationService
  let cryptoService: CredentialsCryptoService

  let inappStore: NotificationInappMessageEntity[]
  let configStore: NotificationWecomConfigEntity[]
  let userMapStore: NotificationWecomUserMapEntity[]
  let deliveryLogStore: NotificationDeliveryLogEntity[]
  let userStore: UserEntity[]

  let enqueueMock: jest.Mock<(...args: unknown[]) => Promise<unknown>>
  let sendTextCardMock: jest.Mock<(input: WeComTextCardInput) => Promise<WeComSendResult>>
  let seq: number

  beforeEach(() => {
    seq = 1
    const configService = {
      get: jest.fn((key: string) => (key === 'env' ? 'test' : undefined)),
    } as unknown as ConfigService
    cryptoService = new CredentialsCryptoService(configService)

    inappStore = []
    configStore = []
    userMapStore = []
    deliveryLogStore = []
    userStore = [
      {
        id: '00000000-0000-4000-8000-000000000101',
        username: 'sales_a',
        nickname: '业务员A',
        status: true,
      } as UserEntity,
      {
        id: '00000000-0000-4000-8000-000000000102',
        username: 'sales_b',
        nickname: '业务员B',
        status: true,
      } as UserEntity,
    ]

    enqueueMock = jest.fn(() =>
      Promise.resolve({
        task: { id: 'outbox-notify-1' },
        deduplicated: false,
      }),
    )
    sendTextCardMock = jest.fn(() =>
      Promise.resolve({ errcode: 0, errmsg: 'ok', msgid: 'wx-msg-1' }),
    )

    const inappRepo = {
      create: jest.fn((data: Partial<NotificationInappMessageEntity>) =>
        ({ ...data }) as NotificationInappMessageEntity,
      ),
      save: jest.fn((entity: NotificationInappMessageEntity) => {
        if (!entity.id) {
          entity.id = `00000000-0000-4000-8000-00000000${String(++seq).padStart(4, '0')}`
          entity.createTime = new Date()
          inappStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
      findOne: jest.fn(({ where }: { where: { id: string, recipientUserId: string } }) =>
        Promise.resolve(
          inappStore.find(
            item => item.id === where.id && item.recipientUserId === where.recipientUserId,
          ) ?? null,
        ),
      ),
      count: jest.fn(({ where }: { where: { recipientUserId: string, isRead: boolean } }) =>
        Promise.resolve(
          inappStore.filter(
            item => item.recipientUserId === where.recipientUserId && item.isRead === where.isRead,
          ).length,
        ),
      ),
    } as unknown as Repository<NotificationInappMessageEntity>

    const wecomConfigRepo = {
      findOne: jest.fn(() => Promise.resolve(configStore[configStore.length - 1] ?? null)),
      create: jest.fn((data: Partial<NotificationWecomConfigEntity>) =>
        ({ ...data }) as NotificationWecomConfigEntity,
      ),
      save: jest.fn((entity: NotificationWecomConfigEntity) => {
        if (!entity.id) {
          entity.id = `cfg-${++seq}`
          entity.createTime = new Date()
          entity.updateTime = new Date()
          configStore.push(entity)
        }
        else {
          entity.updateTime = new Date()
        }
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<NotificationWecomConfigEntity>

    const userMapRepo = {
      findOne: jest.fn(({ where }: { where: { userId?: string, wecomUserId?: string } }) => {
        const found = userMapStore.find((item) => {
          if (where.userId && item.userId !== where.userId)
            return false
          if (where.wecomUserId && item.wecomUserId !== where.wecomUserId)
            return false
          return true
        })
        return Promise.resolve(found ?? null)
      }),
      create: jest.fn((data: Partial<NotificationWecomUserMapEntity>) =>
        ({ ...data }) as NotificationWecomUserMapEntity,
      ),
      save: jest.fn((entity: NotificationWecomUserMapEntity) => {
        if (!entity.id) {
          entity.id = `map-${++seq}`
          entity.createTime = new Date()
          entity.updateTime = new Date()
          userMapStore.push(entity)
        }
        else {
          entity.updateTime = new Date()
        }
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<NotificationWecomUserMapEntity>

    const deliveryLogRepo = {
      create: jest.fn((data: Partial<NotificationDeliveryLogEntity>) =>
        ({ ...data }) as NotificationDeliveryLogEntity,
      ),
      save: jest.fn((entity: NotificationDeliveryLogEntity) => {
        if (!entity.id) {
          entity.id = `log-${++seq}`
          entity.createTime = new Date()
          deliveryLogStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<NotificationDeliveryLogEntity>

    const userRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(userStore.find(u => u.id === where.id) ?? null),
      ),
      find: jest.fn(() => Promise.resolve(userStore)),
    } as unknown as Repository<UserEntity>

    const dataSource = {
      transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          getRepository: (entityCls: unknown) => {
            if (entityCls === NotificationInappMessageEntity)
              return inappRepo
            throw new Error(`未 mock 的 Entity: ${String(entityCls)}`)
          },
        } as unknown as EntityManager
        return cb(manager)
      }),
    } as unknown as DataSource

    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    const wecomClient: WeComClient = {
      sendTextCard: sendTextCardMock,
    }

    service = new NotificationService(
      inappRepo,
      wecomConfigRepo,
      userMapRepo,
      deliveryLogRepo,
      userRepo,
      dataSource,
      cryptoService,
      outboxService,
      wecomClient,
    )
  })

  it('保存企微配置应使用 AES-256-GCM 加密 Secret，且读取配置仅返回掩码与 hasSecret 而不回显明文或密文', async () => {
    const savedVo = await service.upsertWecomConfig({
      name: '外贸事业部企微应用',
      corpId: 'ww-corp-001',
      agentId: '1000002',
      secret: 'super-secret-value-9876',
      adminBaseUrl: 'https://admin.tradeflow.com/',
      visibleScopeNote: '外贸业务部全员',
      isEnabled: true,
    })

    expect(savedVo.hasSecret).toBe(true)
    expect(savedVo.secretMask).toBe('sup****9876')
    expect(savedVo.adminBaseUrl).toBe('https://admin.tradeflow.com')
    expect(savedVo).not.toHaveProperty('secretEncrypted')
    expect(savedVo).not.toHaveProperty('secret')
    expect(configStore[0].secretEncrypted).toMatch(/^v1:/)

    const fetchedVo = await service.getWecomConfig()
    expect(fetchedVo?.hasSecret).toBe(true)
    expect(fetchedVo?.secretMask).toBe('sup****9876')
    expect(fetchedVo).not.toHaveProperty('secretEncrypted')

    // 仅改名称和域名且留空 secret 时应保留原加密凭据
    const originalEncrypted = configStore[0].secretEncrypted
    await service.upsertWecomConfig({
      name: '外贸企微通知',
      corpId: 'ww-corp-001',
      agentId: '1000002',
      adminBaseUrl: 'https://erp.tradeflow.com',
    })
    expect(configStore[0].secretEncrypted).toBe(originalEncrypted)
  })

  it('派发通知应在同一事务内落库站内消息并按标准幂等键入队 Outbox', async () => {
    const bizId = '00000000-0000-4000-8000-000000000801'
    const recipientUserId = userStore[0].id
    const txManager = {
      getRepository: jest.fn(() => ({
        create: jest.fn((data: Partial<NotificationInappMessageEntity>) =>
          ({ ...data }) as NotificationInappMessageEntity,
        ),
        save: jest.fn((entity: NotificationInappMessageEntity) => {
          entity.id = '00000000-0000-4000-8000-000000000901'
          inappStore.push(entity)
          return Promise.resolve(entity)
        }),
      })),
    } as unknown as EntityManager

    const result = await service.dispatchNotification(
      {
        recipientUserId,
        siteId: '00000000-0000-4000-8000-000000000201',
        eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED,
        bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
        bizId,
        title: '【待接单提醒】INQ-20261211-0042',
        summary: '来源站点：Brand-A · 事项：新询盘待接单',
        deepLinkPath: `crm/inquiries/${bizId}`,
        bucket: 'assign-1',
      },
      txManager,
    )

    expect(inappStore).toHaveLength(1)
    expect(inappStore[0].deepLinkPath).toBe(`/crm/inquiries/${bizId}`)
    expect(result.idempotencyKey).toBe(
      `notify:wecom:${NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED}:${bizId}:${recipientUserId}:assign-1`,
    )
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: NOTIFICATION_OUTBOX_TASKS.WECOM_SEND,
        idempotencyKey: result.idempotencyKey,
        connectionKey: NOTIFICATION_WECOM_CONNECTION_KEY_DEFAULT,
        isOutbound: true,
      }),
      txManager,
    )
  })

  it('绑定员工企微 UserID 时若已被其他账号占用应拦截并抛出 WECOM_USER_ID_DUPLICATE', async () => {
    await service.upsertWecomUserMap(userStore[0].id, { wecomUserId: 'zhangsan' })

    await expect(
      service.upsertWecomUserMap(userStore[1].id, { wecomUserId: 'zhangsan' }),
    ).rejects.toMatchObject({
      code: NotificationErrorCode.WECOM_USER_ID_DUPLICATE.code,
    })

    // 同一账号更新为新 wecomUserId 应重置验证状态
    const updated = await service.upsertWecomUserMap(userStore[0].id, { wecomUserId: 'zhangsan_v2' })
    expect(updated.wecomUserId).toBe('zhangsan_v2')
    expect(updated.verifyStatus).toBe(NOTIFICATION_WECOM_VERIFY_STATUS.UNVERIFIED)
  })

  it('测试推送遇到 IP 白名单报错（60020）应写 FAILED 投递日志并更新配置健康状态与最近错误信息', async () => {
    await service.upsertWecomConfig({
      name: '企微通知',
      corpId: 'ww-corp-001',
      agentId: '1000002',
      secret: 'test-secret-1234',
      adminBaseUrl: 'https://admin.tradeflow.com',
    })
    await service.upsertWecomUserMap(userStore[0].id, { wecomUserId: 'zhangsan' })

    sendTextCardMock.mockResolvedValueOnce({
      errcode: 60020,
      errmsg: 'not allow to access from your ip',
    })

    let caughtError: unknown
    try {
      await service.testSend(userStore[0].id, '出口 IP 核验')
    }
    catch (err: unknown) {
      caughtError = err
    }

    expect(caughtError).toBeInstanceOf(BusinessError)
    expect((caughtError as BusinessError).code).toBe(NotificationErrorCode.WECOM_TEST_SEND_FAILED.code)

    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.FAILED)
    expect(deliveryLogStore[0].errorCode).toBe('60020')
    expect(deliveryLogStore[0].errorMessage).toContain('企业可信 IP')

    expect(configStore[0].healthStatus).toBe(NOTIFICATION_WECOM_HEALTH_STATUS.ERROR)
    expect(configStore[0].lastError).toContain('60020')
  })

  it('测试推送成功应写 SENT 投递日志并将配置健康状态与员工验证状态置为正常/已验证', async () => {
    await service.upsertWecomConfig({
      name: '企微通知',
      corpId: 'ww-corp-001',
      agentId: '1000002',
      secret: 'test-secret-1234',
      adminBaseUrl: 'https://admin.tradeflow.com',
    })
    await service.upsertWecomUserMap(userStore[0].id, { wecomUserId: 'zhangsan' })

    const res = await service.testSend(userStore[0].id)

    expect(res.success).toBe(true)
    expect(res.wecomUserId).toBe('zhangsan')
    expect(res.msgid).toBe('wx-msg-1')
    expect(deliveryLogStore).toHaveLength(1)
    expect(deliveryLogStore[0].status).toBe(NOTIFICATION_DELIVERY_STATUS.SENT)
    expect(configStore[0].healthStatus).toBe(NOTIFICATION_WECOM_HEALTH_STATUS.HEALTHY)
    expect(configStore[0].lastError).toBeNull()
    expect(userMapStore[0].verifyStatus).toBe(NOTIFICATION_WECOM_VERIFY_STATUS.VERIFIED)
  })
})
