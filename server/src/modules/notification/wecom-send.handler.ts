/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 企业微信推送 Outbox 处理器（notification.wecom.send）：发送前校验用户、二次核查业务状态、脱敏推卡片
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { NotificationDeliveryLogEntity } from './entities/notification-delivery-log.entity'
import { NotificationWecomConfigEntity } from './entities/notification-wecom-config.entity'
import { NotificationWecomUserMapEntity } from './entities/notification-wecom-user-map.entity'
import { NotificationTargetVerifierRegistry } from './notification-target-verifier.registry'
import {
  NOTIFICATION_DELIVERY_STATUS,
  NOTIFICATION_OUTBOX_TASKS,
  NOTIFICATION_WECOM_HEALTH_STATUS,
  NOTIFICATION_WECOM_VERIFY_STATUS,
} from './notification.constants'
import {
  buildWecomDeepLink,
  hasInvalidWeComUser,
  resolveWeComErrorGuide,
  WECOM_CLIENT,
} from './wecom-client.interface'
import type { WeComClient } from './wecom-client.interface'
import { CredentialsCryptoService } from '../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../worker/worker-handler.registry'
import { UserEntity } from '../system/entities/user.entity'

@Injectable()
export class NotificationWecomSendHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(NotificationWecomSendHandler.name)
  readonly taskType = NOTIFICATION_OUTBOX_TASKS.WECOM_SEND

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(NotificationWecomConfigEntity)
    private readonly wecomConfigRepo: Repository<NotificationWecomConfigEntity>,
    @InjectRepository(NotificationWecomUserMapEntity)
    private readonly userMapRepo: Repository<NotificationWecomUserMapEntity>,
    @InjectRepository(NotificationDeliveryLogEntity)
    private readonly deliveryLogRepo: Repository<NotificationDeliveryLogEntity>,
    private readonly verifierRegistry: NotificationTargetVerifierRegistry,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    @Inject(WECOM_CLIENT)
    private readonly wecomClient: WeComClient,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = task.payload ?? {}
    const inappMessageId = typeof payload.inappMessageId === 'string' ? payload.inappMessageId : null
    const recipientUserId = typeof payload.recipientUserId === 'string' ? payload.recipientUserId : ''
    const eventType = typeof payload.eventType === 'string' ? payload.eventType : ''
    const bizType = typeof payload.bizType === 'string' ? payload.bizType : ''
    const bizId = typeof payload.bizId === 'string' ? payload.bizId : ''
    const title = typeof payload.title === 'string' ? payload.title.trim() : ''
    const summary = typeof payload.summary === 'string' ? payload.summary.trim() : ''
    const deepLinkPath = typeof payload.deepLinkPath === 'string' ? payload.deepLinkPath : '/'
    const idempotencyKey = typeof payload.idempotencyKey === 'string'
      ? payload.idempotencyKey
      : task.idempotencyKey

    if (!recipientUserId || !eventType || !bizType || !bizId)
      throw new Error('企业微信通知任务载荷缺少必要字段')

    // 1. 校验目标系统用户存在且启用
    const user = await this.userRepo.findOne({ where: { id: recipientUserId } })
    if (!user?.status) {
      const reason = !user ? '目标接收人账号不存在' : '目标接收人账号已停用'
      await this.recordLog({
        inappMessageId,
        recipientUserId,
        wecomUserId: null,
        eventType,
        bizType,
        bizId,
        idempotencyKey,
        status: NOTIFICATION_DELIVERY_STATUS.SKIPPED,
        errorCode: null,
        errorMessage: reason,
        sentAt: null,
      })
      return {
        outcome: 'succeeded',
        result: { status: 'SKIPPED', reason },
      }
    }

    // 2. 二次校验业务事项是否仍待处理且负责人未改派（未注册时默认放行）
    const verifyResult = await this.verifierRegistry.verify({
      bizType,
      bizId,
      eventType,
      recipientUserId,
      payload,
    })
    if (!verifyResult.shouldSend) {
      const trimmedReason = verifyResult.reason?.trim()
      const reason = trimmedReason && trimmedReason.length > 0
        ? trimmedReason
        : '业务事项已处理或负责人已改派，跳过推送'
      await this.recordLog({
        inappMessageId,
        recipientUserId,
        wecomUserId: null,
        eventType,
        bizType,
        bizId,
        idempotencyKey,
        status: NOTIFICATION_DELIVERY_STATUS.SKIPPED,
        errorCode: null,
        errorMessage: reason,
        sentAt: null,
      })
      return {
        outcome: 'succeeded',
        result: { status: 'SKIPPED', reason },
      }
    }

    // 3. 校验企微渠道启用状态与员工 UserID 映射（停用或未映射均写 UNMAPPED，不重试阻断）
    const config = await this.wecomConfigRepo.findOne({
      where: {},
      order: { createTime: 'DESC' },
    })
    if (!config?.isEnabled) {
      const reason = !config ? '尚未配置企业微信自建应用' : '企业微信通知渠道已停用'
      await this.recordLog({
        inappMessageId,
        recipientUserId,
        wecomUserId: null,
        eventType,
        bizType,
        bizId,
        idempotencyKey,
        status: NOTIFICATION_DELIVERY_STATUS.UNMAPPED,
        errorCode: null,
        errorMessage: reason,
        sentAt: null,
      })
      return {
        outcome: 'succeeded',
        result: { status: 'UNMAPPED', reason },
      }
    }

    const userMap = await this.userMapRepo.findOne({ where: { userId: recipientUserId } })
    if (!userMap?.wecomUserId.trim()) {
      const reason = '目标员工未映射企业微信 UserID'
      await this.recordLog({
        inappMessageId,
        recipientUserId,
        wecomUserId: null,
        eventType,
        bizType,
        bizId,
        idempotencyKey,
        status: NOTIFICATION_DELIVERY_STATUS.UNMAPPED,
        errorCode: null,
        errorMessage: reason,
        sentAt: null,
      })
      return {
        outcome: 'succeeded',
        result: { status: 'UNMAPPED', reason },
      }
    }

    // 4. 发送脱敏标题+摘要+受控鉴权深链（禁止向企微正文透传敏感客户字段）
    const cardTitle = title || '【业务待办提醒】'
    const cardDescription = summary || '您有新的待处理业务事项，请点击查看详情。'
    const cardUrl = buildWecomDeepLink(config.adminBaseUrl, deepLinkPath)

    try {
      const secretPlain = this.credentialsCryptoService.decrypt(config.secretEncrypted)
      const sendResult = await this.wecomClient.sendTextCard({
        corpId: config.corpId,
        agentId: config.agentId,
        secretPlain,
        toUser: userMap.wecomUserId,
        title: cardTitle,
        description: cardDescription,
        url: cardUrl,
      })

      const invalidUserHit = hasInvalidWeComUser(sendResult.invaliduser, userMap.wecomUserId)
      if (sendResult.errcode !== 0 || invalidUserHit) {
        const errorCode = sendResult.errcode !== 0 ? String(sendResult.errcode) : '81013'
        const guideMessage = resolveWeComErrorGuide(
          sendResult.errcode,
          sendResult.errmsg,
          sendResult.invaliduser,
        )

        await this.recordLog({
          inappMessageId,
          recipientUserId,
          wecomUserId: userMap.wecomUserId,
          eventType,
          bizType,
          bizId,
          idempotencyKey,
          status: NOTIFICATION_DELIVERY_STATUS.FAILED,
          errorCode,
          errorMessage: guideMessage,
          sentAt: null,
        })

        config.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.ERROR
        config.lastError = guideMessage
        await this.wecomConfigRepo.save(config)

        if (sendResult.errcode === 81013 || invalidUserHit) {
          userMap.verifyStatus = NOTIFICATION_WECOM_VERIFY_STATUS.OUT_OF_SCOPE
          userMap.lastVerifiedAt = new Date()
          await this.userMapRepo.save(userMap)
        }

        throw new Error(guideMessage)
      }

      const now = new Date()
      await this.recordLog({
        inappMessageId,
        recipientUserId,
        wecomUserId: userMap.wecomUserId,
        eventType,
        bizType,
        bizId,
        idempotencyKey,
        status: NOTIFICATION_DELIVERY_STATUS.SENT,
        errorCode: null,
        errorMessage: null,
        sentAt: now,
      })

      return {
        outcome: 'succeeded',
        result: {
          status: 'SENT',
          wecomUserId: userMap.wecomUserId,
          msgid: sendResult.msgid ?? null,
        },
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      // 仅在尚未写入 FAILED 日志（即抛自解密或 HTTP 网络异常）时补记 FAILED 日志
      const isApiError = message.startsWith('[errcode=')
      if (!isApiError) {
        await this.recordLog({
          inappMessageId,
          recipientUserId,
          wecomUserId: userMap.wecomUserId,
          eventType,
          bizType,
          bizId,
          idempotencyKey,
          status: NOTIFICATION_DELIVERY_STATUS.FAILED,
          errorCode: 'REQUEST_ERROR',
          errorMessage: message,
          sentAt: null,
        })

        config.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.ERROR
        config.lastError = message
        await this.wecomConfigRepo.save(config)
      }

      this.logger.warn(
        `企微通知发送失败 [taskId=${task.id}, bizId=${bizId}, recipient=${recipientUserId}]：${message}`,
      )
      throw err
    }
  }

  private async recordLog(data: {
    inappMessageId: string | null
    recipientUserId: string
    wecomUserId: string | null
    eventType: string
    bizType: string
    bizId: string
    idempotencyKey: string
    status: number
    errorCode: string | null
    errorMessage: string | null
    sentAt: Date | null
  }): Promise<NotificationDeliveryLogEntity> {
    const entity = this.deliveryLogRepo.create(data)
    return this.deliveryLogRepo.save(entity)
  }
}
