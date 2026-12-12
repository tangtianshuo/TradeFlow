/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知核心服务：事务内站内通知+Outbox入队、站内已读管理、企微加密配置、员工映射与测试推送
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type {
  DeliveryLogPageDto,
  DeliveryLogVo,
  InappMessagePageDto,
  InappMessagePageVo,
  InappMessageVo,
  InappReadAllVo,
  WecomConfigUpsertDto,
  WecomConfigVo,
  WecomTestSendVo,
  WecomUserMapQueryDto,
  WecomUserMapUpsertDto,
  WecomUserMapVo,
} from './dto/notification.dto'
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
import {
  buildWecomDeepLink,
  hasInvalidWeComUser,
  resolveWeComErrorGuide,
  WECOM_CLIENT,
} from './wecom-client.interface'
import type { WeComClient } from './wecom-client.interface'
import { CredentialsCryptoService } from '../../common/crypto/credentials-crypto.service'
import { businessError } from '../../common/exceptions/business-error'
import type { PageResult } from '../../common/interfaces/page-result.interface'
import { OutboxService } from '../../worker/outbox.service'
import { UserEntity } from '../system/entities/user.entity'

export interface DispatchNotificationInput {
  recipientUserId: string
  siteId?: string | null
  eventType: string
  bizType: string
  bizId: string
  title: string
  summary: string
  deepLinkPath: string
  dueAt?: Date | null
  /** 幂等时间桶（默认 'default'，周期催办可按半小时或告警阶段传桶标识） */
  bucket?: string
  /** 是否同时入队企微推送，默认 true */
  sendWecom?: boolean
  /** 透传给 NotificationTargetVerifier 的附加上下文（严禁包含客户敏感正文） */
  verifierContext?: Record<string, unknown>
}

export interface DispatchNotificationResult {
  inappMessage: NotificationInappMessageEntity
  outboxTaskId: string | null
  idempotencyKey: string | null
  deduplicated: boolean
}

/** 将企微 Secret 明文脱敏为掩码形态 */
export function maskWecomSecret(rawSecret: string): string {
  const trimmed = rawSecret.trim()
  if (!trimmed || trimmed.length <= 4)
    return '****'
  if (trimmed.length <= 8)
    return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`
}

function normalizeDeepLinkPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed)
    return '/'
  return (trimmed.startsWith('/') ? trimmed : `/${trimmed}`).slice(0, 255)
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name)

  constructor(
    @InjectRepository(NotificationInappMessageEntity)
    private readonly inappRepo: Repository<NotificationInappMessageEntity>,
    @InjectRepository(NotificationWecomConfigEntity)
    private readonly wecomConfigRepo: Repository<NotificationWecomConfigEntity>,
    @InjectRepository(NotificationWecomUserMapEntity)
    private readonly userMapRepo: Repository<NotificationWecomUserMapEntity>,
    @InjectRepository(NotificationDeliveryLogEntity)
    private readonly deliveryLogRepo: Repository<NotificationDeliveryLogEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    private readonly outboxService: OutboxService,
    @Inject(WECOM_CLIENT)
    private readonly wecomClient: WeComClient,
  ) {}

  /**
   * 派发内部提醒：在业务同一数据库事务内落库站内消息，并幂等入队企微推送 Outbox 任务。
   * 站内待办永远是第一真相源，即使后续企微发送失败或暂停也不影响站内可见性。
   */
  async dispatchNotification(
    input: DispatchNotificationInput,
    manager?: EntityManager,
  ): Promise<DispatchNotificationResult> {
    const runInTx = async (txManager: EntityManager): Promise<DispatchNotificationResult> => {
      const txInappRepo = txManager.getRepository(NotificationInappMessageEntity)
      const normalizedEventType = input.eventType.trim().slice(0, 48)
      const normalizedBizType = input.bizType.trim().slice(0, 32)
      const normalizedTitle = input.title.trim().slice(0, 200)
      const normalizedSummary = input.summary.trim().slice(0, 500)
      const normalizedDeepLink = normalizeDeepLinkPath(input.deepLinkPath)

      const inappEntity = txInappRepo.create({
        recipientUserId: input.recipientUserId,
        siteId: input.siteId ?? null,
        eventType: normalizedEventType,
        bizType: normalizedBizType,
        bizId: input.bizId,
        title: normalizedTitle,
        summary: normalizedSummary,
        deepLinkPath: normalizedDeepLink,
        dueAt: input.dueAt ?? null,
        isRead: false,
        readAt: null,
      })

      const savedInapp = await txInappRepo.save(inappEntity)

      if (input.sendWecom === false) {
        return {
          inappMessage: savedInapp,
          outboxTaskId: null,
          idempotencyKey: null,
          deduplicated: false,
        }
      }

      const trimmedBucket = input.bucket?.trim()
      const bucket = trimmedBucket && trimmedBucket.length > 0 ? trimmedBucket : 'default'
      const idempotencyKey = `notify:wecom:${normalizedEventType}:${input.bizId}:${input.recipientUserId}:${bucket}`

      const enqueued = await this.outboxService.enqueue(
        {
          taskType: NOTIFICATION_OUTBOX_TASKS.WECOM_SEND,
          idempotencyKey,
          connectionKey: NOTIFICATION_WECOM_CONNECTION_KEY_DEFAULT,
          isOutbound: true,
          payload: {
            inappMessageId: savedInapp.id,
            recipientUserId: savedInapp.recipientUserId,
            siteId: savedInapp.siteId,
            eventType: savedInapp.eventType,
            bizType: savedInapp.bizType,
            bizId: savedInapp.bizId,
            title: savedInapp.title,
            summary: savedInapp.summary,
            deepLinkPath: savedInapp.deepLinkPath,
            dueAt: savedInapp.dueAt ? savedInapp.dueAt.toISOString() : null,
            idempotencyKey,
            verifierContext: input.verifierContext ?? {},
          },
        },
        txManager,
      )

      return {
        inappMessage: savedInapp,
        outboxTaskId: enqueued.task.id,
        idempotencyKey,
        deduplicated: enqueued.deduplicated,
      }
    }

    if (manager)
      return runInTx(manager)

    return this.dataSource.transaction(txManager => runInTx(txManager))
  }

  /** 分页查询当前登录用户的站内待办与未读数 */
  async getInappPage(userId: string, dto: InappMessagePageDto): Promise<InappMessagePageVo> {
    const qb = this.inappRepo
      .createQueryBuilder('msg')
      .where('msg.recipientUserId = :userId', { userId })
      .orderBy('msg.isRead', 'ASC')
      .addOrderBy('msg.createTime', 'DESC')

    if (dto.isRead !== undefined)
      qb.andWhere('msg.isRead = :isRead', { isRead: dto.isRead })
    if (dto.eventType?.trim())
      qb.andWhere('msg.eventType = :eventType', { eventType: dto.eventType.trim() })
    if (dto.bizType?.trim())
      qb.andWhere('msg.bizType = :bizType', { bizType: dto.bizType.trim() })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const unreadCount = await this.inappRepo.count({
      where: { recipientUserId: userId, isRead: false },
    })

    return {
      list: records.map(item => this.toInappVo(item)),
      total,
      unreadCount,
    }
  }

  /** 标记单条站内消息为已读 */
  async markInappRead(userId: string, id: string): Promise<InappMessageVo> {
    const msg = await this.inappRepo.findOne({
      where: { id, recipientUserId: userId },
    })

    if (!msg) {
      throw businessError(NotificationErrorCode.INAPP_MESSAGE_NOT_EXISTS.message, {
        code: NotificationErrorCode.INAPP_MESSAGE_NOT_EXISTS,
      })
    }

    if (!msg.isRead) {
      msg.isRead = true
      msg.readAt = new Date()
      await this.inappRepo.save(msg)
    }

    return this.toInappVo(msg)
  }

  /** 将当前用户全部未读站内消息标记为已读 */
  async markAllInappRead(userId: string): Promise<InappReadAllVo> {
    const now = new Date()
    const result = await this.inappRepo
      .createQueryBuilder()
      .update(NotificationInappMessageEntity)
      .set({ isRead: true, readAt: now })
      .where('recipient_user_id = :userId AND is_read = false AND deleted_at IS NULL', {
        userId,
      })
      .execute()

    return { affectedCount: result.affected ?? 0 }
  }

  /** 查询企业微信自建应用配置（严禁回显明文或密文 Secret，仅返回脱敏掩码与 hasSecret） */
  async getWecomConfig(): Promise<WecomConfigVo | null> {
    const config = await this.wecomConfigRepo.findOne({
      where: {},
      order: { createTime: 'DESC' },
    })
    return config ? this.toWecomConfigVo(config) : null
  }

  /** 创建或更新企业微信自建应用配置（Secret 使用 AES-256-GCM 加密存储） */
  async upsertWecomConfig(dto: WecomConfigUpsertDto): Promise<WecomConfigVo> {
    const existing = await this.wecomConfigRepo.findOne({
      where: {},
      order: { createTime: 'DESC' },
    })

    const rawSecret = dto.secret?.trim()
    if (!existing && !rawSecret) {
      throw businessError('首次配置企业微信自建应用时必须提供应用 Secret', {
        code: NotificationErrorCode.WECOM_CONFIG_NOT_EXISTS,
      })
    }

    const corpId = dto.corpId.trim()
    const agentId = dto.agentId.trim()
    const adminBaseUrl = dto.adminBaseUrl.trim().replace(/\/+$/, '')

    if (existing) {
      const credentialsChanged = Boolean(rawSecret)
        || existing.corpId !== corpId
        || existing.agentId !== agentId

      existing.name = dto.name.trim()
      existing.corpId = corpId
      existing.agentId = agentId
      existing.adminBaseUrl = adminBaseUrl
      if (dto.visibleScopeNote !== undefined) {
        const note = dto.visibleScopeNote.trim()
        existing.visibleScopeNote = note.length > 0 ? note : null
      }
      if (dto.isEnabled !== undefined)
        existing.isEnabled = dto.isEnabled
      if (rawSecret)
        existing.secretEncrypted = this.credentialsCryptoService.encrypt(rawSecret)
      if (credentialsChanged) {
        existing.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.PENDING
        existing.lastError = null
      }

      const saved = await this.wecomConfigRepo.save(existing)
      return this.toWecomConfigVo(saved)
    }

    const trimmedScopeNote = dto.visibleScopeNote?.trim()
    const entity = this.wecomConfigRepo.create({
      name: dto.name.trim(),
      corpId,
      agentId,
      secretEncrypted: this.credentialsCryptoService.encrypt(rawSecret!),
      adminBaseUrl,
      visibleScopeNote: trimmedScopeNote && trimmedScopeNote.length > 0 ? trimmedScopeNote : null,
      isEnabled: dto.isEnabled ?? true,
      healthStatus: NOTIFICATION_WECOM_HEALTH_STATUS.PENDING,
      lastError: null,
    })

    const saved = await this.wecomConfigRepo.save(entity)
    return this.toWecomConfigVo(saved)
  }

  /** 分页查询员工企微 UserID 映射关系 */
  async listWecomUserMaps(dto: WecomUserMapQueryDto): Promise<PageResult<WecomUserMapVo>> {
    const keyword = dto.keyword?.trim()
    let matchedUserIds: string[] = []
    if (keyword) {
      const matchedUsers = await this.userRepo
        .createQueryBuilder('u')
        .where('u.username ILIKE :kw OR u.nickname ILIKE :kw', { kw: `%${keyword}%` })
        .getMany()
      matchedUserIds = matchedUsers.map(item => item.id)
    }

    const qb = this.userMapRepo
      .createQueryBuilder('map')
      .orderBy('map.updateTime', 'DESC')

    if (dto.verifyStatus !== undefined)
      qb.andWhere('map.verifyStatus = :verifyStatus', { verifyStatus: dto.verifyStatus })

    if (keyword) {
      if (matchedUserIds.length > 0) {
        qb.andWhere(
          '(map.wecomUserId ILIKE :kw OR map.userId IN (:...matchedUserIds))',
          { kw: `%${keyword}%`, matchedUserIds },
        )
      }
      else {
        qb.andWhere('map.wecomUserId ILIKE :kw', { kw: `%${keyword}%` })
      }
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const userIds = [...new Set(records.map(item => item.userId))]
    const users = userIds.length > 0
      ? await this.userRepo.find({ where: { id: In(userIds) } })
      : []
    const userById = new Map(users.map(u => [u.id, u]))

    return {
      list: records.map(item => this.toWecomUserMapVo(item, userById.get(item.userId) ?? null)),
      total,
    }
  }

  /** 绑定或更新指定员工的企业微信 UserID（双向唯一防冲突校验） */
  async upsertWecomUserMap(userId: string, dto: WecomUserMapUpsertDto): Promise<WecomUserMapVo> {
    const user = await this.userRepo.findOne({ where: { id: userId } })
    if (!user) {
      throw businessError('目标系统员工不存在', {
        code: NotificationErrorCode.WECOM_USER_MAP_NOT_EXISTS,
      })
    }

    const wecomUserId = dto.wecomUserId.trim()
    const duplicate = await this.userMapRepo.findOne({ where: { wecomUserId } })
    if (duplicate && duplicate.userId !== userId) {
      throw businessError(NotificationErrorCode.WECOM_USER_ID_DUPLICATE.message, {
        code: NotificationErrorCode.WECOM_USER_ID_DUPLICATE,
      })
    }

    const existing = await this.userMapRepo.findOne({ where: { userId } })
    if (existing) {
      if (existing.wecomUserId !== wecomUserId) {
        existing.wecomUserId = wecomUserId
        existing.verifyStatus = NOTIFICATION_WECOM_VERIFY_STATUS.UNVERIFIED
        existing.lastVerifiedAt = null
      }
      const saved = await this.userMapRepo.save(existing)
      return this.toWecomUserMapVo(saved, user)
    }

    const created = this.userMapRepo.create({
      userId,
      wecomUserId,
      verifyStatus: NOTIFICATION_WECOM_VERIFY_STATUS.UNVERIFIED,
      lastVerifiedAt: null,
    })
    const saved = await this.userMapRepo.save(created)
    return this.toWecomUserMapVo(saved, user)
  }

  /**
   * 向已映射员工实发脱敏测试卡片并写入投递日志；
   * 遇到 IP 白名单、不在可见范围等企微报错均留痕，并同步更新配置健康状态与最近错误信息。
   */
  async testSend(userId: string, message?: string): Promise<WecomTestSendVo> {
    const config = await this.wecomConfigRepo.findOne({
      where: {},
      order: { createTime: 'DESC' },
    })
    if (!config) {
      throw businessError(NotificationErrorCode.WECOM_CONFIG_NOT_EXISTS.message, {
        code: NotificationErrorCode.WECOM_CONFIG_NOT_EXISTS,
      })
    }

    const userMap = await this.userMapRepo.findOne({ where: { userId } })
    if (!userMap?.wecomUserId.trim()) {
      throw businessError(NotificationErrorCode.WECOM_USER_MAP_NOT_EXISTS.message, {
        code: NotificationErrorCode.WECOM_USER_MAP_NOT_EXISTS,
      })
    }

    const user = await this.userRepo.findOne({ where: { id: userId } })
    if (!user?.status) {
      throw businessError('目标员工不存在或已停用，无法发送测试推送', {
        code: NotificationErrorCode.WECOM_USER_MAP_NOT_EXISTS,
      })
    }

    const bizId = randomUUID()
    const idempotencyKey = `notify:wecom:${NOTIFICATION_EVENT_TYPES.WECOM_TEST}:${bizId}:${userId}:${Date.now()}`
    const safeDesc = message?.trim()
      ? `测试说明：${message.trim().slice(0, 120)} · 状态：渠道连通性测试`
      : '测试说明：企业微信自建应用连通性与可见范围验证 · 请在后台确认回执'

    try {
      const secretPlain = this.credentialsCryptoService.decrypt(config.secretEncrypted)
      const sendResult = await this.wecomClient.sendTextCard({
        corpId: config.corpId,
        agentId: config.agentId,
        secretPlain,
        toUser: userMap.wecomUserId,
        title: '【通道测试】TradeFlow 企业微信通知连通性验证',
        description: safeDesc,
        url: buildWecomDeepLink(config.adminBaseUrl, '/notification/inapp'),
      })

      const invalidUserHit = hasInvalidWeComUser(sendResult.invaliduser, userMap.wecomUserId)
      if (sendResult.errcode !== 0 || invalidUserHit) {
        const effectiveErrCode = sendResult.errcode !== 0 ? String(sendResult.errcode) : '81013'
        const guideMessage = resolveWeComErrorGuide(
          sendResult.errcode,
          sendResult.errmsg,
          sendResult.invaliduser,
        )
        const now = new Date()

        const failedLog = await this.deliveryLogRepo.save(
          this.deliveryLogRepo.create({
            inappMessageId: null,
            recipientUserId: userId,
            wecomUserId: userMap.wecomUserId,
            eventType: NOTIFICATION_EVENT_TYPES.WECOM_TEST,
            bizType: NOTIFICATION_BIZ_TYPES.SYSTEM_TEST,
            bizId,
            idempotencyKey,
            status: NOTIFICATION_DELIVERY_STATUS.FAILED,
            errorCode: effectiveErrCode,
            errorMessage: guideMessage,
            sentAt: null,
          }),
        )

        config.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.ERROR
        config.lastError = guideMessage
        await this.wecomConfigRepo.save(config)

        if (sendResult.errcode === 81013 || invalidUserHit) {
          userMap.verifyStatus = NOTIFICATION_WECOM_VERIFY_STATUS.OUT_OF_SCOPE
          userMap.lastVerifiedAt = now
          await this.userMapRepo.save(userMap)
        }

        throw businessError(`企业微信测试消息发送失败：${guideMessage}`, {
          code: NotificationErrorCode.WECOM_TEST_SEND_FAILED,
          data: {
            deliveryLogId: failedLog.id,
            errcode: effectiveErrCode,
            errmsg: sendResult.errmsg,
            invaliduser: sendResult.invaliduser ?? null,
          },
        })
      }

      const now = new Date()
      const successLog = await this.deliveryLogRepo.save(
        this.deliveryLogRepo.create({
          inappMessageId: null,
          recipientUserId: userId,
          wecomUserId: userMap.wecomUserId,
          eventType: NOTIFICATION_EVENT_TYPES.WECOM_TEST,
          bizType: NOTIFICATION_BIZ_TYPES.SYSTEM_TEST,
          bizId,
          idempotencyKey,
          status: NOTIFICATION_DELIVERY_STATUS.SENT,
          errorCode: null,
          errorMessage: null,
          sentAt: now,
        }),
      )

      config.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.HEALTHY
      config.lastError = null
      await this.wecomConfigRepo.save(config)

      userMap.verifyStatus = NOTIFICATION_WECOM_VERIFY_STATUS.VERIFIED
      userMap.lastVerifiedAt = now
      await this.userMapRepo.save(userMap)

      return {
        success: true,
        deliveryLogId: successLog.id,
        wecomUserId: userMap.wecomUserId,
        errcode: 0,
        errmsg: sendResult.errmsg,
        msgid: sendResult.msgid ?? null,
      }
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'BusinessError')
        throw err

      const rawMessage = err instanceof Error ? err.message : String(err)
      const errorMessage = `企业微信测试消息发送异常：${rawMessage}`

      const failedLog = await this.deliveryLogRepo.save(
        this.deliveryLogRepo.create({
          inappMessageId: null,
          recipientUserId: userId,
          wecomUserId: userMap.wecomUserId,
          eventType: NOTIFICATION_EVENT_TYPES.WECOM_TEST,
          bizType: NOTIFICATION_BIZ_TYPES.SYSTEM_TEST,
          bizId,
          idempotencyKey,
          status: NOTIFICATION_DELIVERY_STATUS.FAILED,
          errorCode: 'REQUEST_ERROR',
          errorMessage,
          sentAt: null,
        }),
      )

      config.healthStatus = NOTIFICATION_WECOM_HEALTH_STATUS.ERROR
      config.lastError = errorMessage
      await this.wecomConfigRepo.save(config)

      this.logger.warn(`企微测试推送失败 [userId=${userId}]：${errorMessage}`)

      throw businessError(errorMessage, {
        code: NotificationErrorCode.WECOM_TEST_SEND_FAILED,
        data: {
          deliveryLogId: failedLog.id,
          errcode: 'REQUEST_ERROR',
          errmsg: rawMessage,
        },
      })
    }
  }

  /** 分页查询外部推送投递与诊断日志 */
  async getDeliveryLogPage(dto: DeliveryLogPageDto): Promise<PageResult<DeliveryLogVo>> {
    const qb = this.deliveryLogRepo
      .createQueryBuilder('log')
      .orderBy('log.createTime', 'DESC')

    if (dto.status !== undefined)
      qb.andWhere('log.status = :status', { status: dto.status })
    if (dto.eventType?.trim())
      qb.andWhere('log.eventType = :eventType', { eventType: dto.eventType.trim() })
    if (dto.bizType?.trim())
      qb.andWhere('log.bizType = :bizType', { bizType: dto.bizType.trim() })
    if (dto.bizId)
      qb.andWhere('log.bizId = :bizId', { bizId: dto.bizId })
    if (dto.recipientUserId)
      qb.andWhere('log.recipientUserId = :recipientUserId', { recipientUserId: dto.recipientUserId })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toDeliveryLogVo(item)),
      total,
    }
  }

  toInappVo(entity: NotificationInappMessageEntity): InappMessageVo {
    return {
      id: entity.id,
      recipientUserId: entity.recipientUserId,
      siteId: entity.siteId,
      eventType: entity.eventType,
      bizType: entity.bizType,
      bizId: entity.bizId,
      title: entity.title,
      summary: entity.summary,
      deepLinkPath: entity.deepLinkPath,
      dueAt: entity.dueAt,
      isRead: entity.isRead,
      readAt: entity.readAt,
      createTime: entity.createTime,
    }
  }

  toWecomConfigVo(entity: NotificationWecomConfigEntity): WecomConfigVo {
    let secretMask = '****'
    if (entity.secretEncrypted) {
      try {
        const plain = this.credentialsCryptoService.decrypt(entity.secretEncrypted)
        secretMask = maskWecomSecret(plain)
      }
      catch {
        secretMask = '****'
      }
    }

    return {
      id: entity.id,
      name: entity.name,
      corpId: entity.corpId,
      agentId: entity.agentId,
      secretMask,
      hasSecret: Boolean(entity.secretEncrypted),
      adminBaseUrl: entity.adminBaseUrl,
      visibleScopeNote: entity.visibleScopeNote,
      isEnabled: entity.isEnabled,
      healthStatus: entity.healthStatus,
      lastError: entity.lastError,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }

  toWecomUserMapVo(entity: NotificationWecomUserMapEntity, user: UserEntity | null): WecomUserMapVo {
    return {
      id: entity.id,
      userId: entity.userId,
      username: user?.username ?? null,
      nickname: user?.nickname ?? null,
      userStatus: user ? user.status : null,
      wecomUserId: entity.wecomUserId,
      verifyStatus: entity.verifyStatus,
      lastVerifiedAt: entity.lastVerifiedAt,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }

  toDeliveryLogVo(entity: NotificationDeliveryLogEntity): DeliveryLogVo {
    return {
      id: entity.id,
      inappMessageId: entity.inappMessageId,
      recipientUserId: entity.recipientUserId,
      wecomUserId: entity.wecomUserId,
      eventType: entity.eventType,
      bizType: entity.bizType,
      bizId: entity.bizId,
      idempotencyKey: entity.idempotencyKey,
      status: entity.status,
      errorCode: entity.errorCode,
      errorMessage: entity.errorMessage,
      sentAt: entity.sentAt,
      createTime: entity.createTime,
    }
  }
}
