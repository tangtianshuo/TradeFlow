/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 授权群发与抑制名单服务：ESP 通道查询、批次创建（抑制过滤与逐收件人入队）、取消、Webhook 验签投影与抑制维护
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, Raw } from 'typeorm'
import type { EntityManager } from 'typeorm'
import type { Repository } from 'typeorm'

import { completeCampaign } from './complete-campaign'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { OutboxService } from '../../../worker/outbox.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { MailCampaignRecipientEntity } from '../entities/mail-campaign-recipient.entity'
import { MailCampaignSendEntity } from '../entities/mail-campaign-send.entity'
import { MailEspChannelEntity } from '../entities/mail-esp-channel.entity'
import { MailEspWebhookEventEntity } from '../entities/mail-esp-webhook-event.entity'
import { MailSuppressionListEntity } from '../entities/mail-suppression-list.entity'
import { MailErrorCode } from '../error-codes'
import {
  MAIL_CAMPAIGN_MAX_RECIPIENTS,
  MAIL_CAMPAIGN_RECIPIENT_STATUS,
  MAIL_CAMPAIGN_STATUS,
  MAIL_OUTBOX_TASKS,
} from '../mail.constants'
import {
  mapEspEventToRecipientStatus,
  mapEspEventToSuppressionReason,
  normalizeEmailAddress,
  resolveRecipientStatusProjection,
  sanitizeMailHtml,
  verifyEspWebhookSignature,
} from '../mail.utils'
import type { MailEspWebhookResultVo } from './dto/campaign.dto'
import type {
  MailCampaignCreateDto,
  MailCampaignPageDto,
  MailCampaignSendVo,
  MailEspChannelVo,
  MailSuppressionCreateDto,
  MailSuppressionPageDto,
  MailSuppressionVo,
} from './dto/campaign.dto'

@Injectable()
export class MailCampaignService {
  private readonly logger = new Logger(MailCampaignService.name)

  constructor(
    @InjectRepository(MailEspChannelEntity)
    private readonly espChannelRepo: Repository<MailEspChannelEntity>,
    @InjectRepository(MailCampaignSendEntity)
    private readonly campaignRepo: Repository<MailCampaignSendEntity>,
    @InjectRepository(MailCampaignRecipientEntity)
    private readonly recipientRepo: Repository<MailCampaignRecipientEntity>,
    @InjectRepository(MailSuppressionListEntity)
    private readonly suppressionRepo: Repository<MailSuppressionListEntity>,
    @InjectRepository(MailEspWebhookEventEntity)
    private readonly webhookEventRepo: Repository<MailEspWebhookEventEntity>,
    @InjectRepository(OutboxTaskEntity)
    private readonly outboxTaskRepo: Repository<OutboxTaskEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    private readonly outboxService: OutboxService,
    private readonly siteScopeService: SiteScopeService,
    private readonly dataSource: DataSource,
  ) {}

  /** 可用 ESP 通道列表（授权群发仅允许独立子域名通道，ADR-05） */
  async getEspChannels(): Promise<MailEspChannelVo[]> {
    const channels = await this.espChannelRepo.find({ order: { createTime: 'DESC' } })
    return channels.map(channel => ({
      id: channel.id,
      name: channel.name,
      providerCode: channel.providerCode,
      sendingDomain: channel.sendingDomain,
      fromEmail: channel.fromEmail,
      replyToEmail: channel.replyToEmail,
      dailyLimit: channel.dailyLimit,
      isEnabled: channel.isEnabled,
      hasApiKey: Boolean(channel.apiKeyEncrypted),
      createTime: channel.createTime.getTime(),
    }))
  }

  /** 群发批次分页（站点数据范围过滤） */
  async getCampaignPage(dto: MailCampaignPageDto, userId: string): Promise<PageResult<MailCampaignSendVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }

    const qb = this.campaignRepo.createQueryBuilder('c').orderBy('c.createTime', 'DESC')
    if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
      if (scope.allowedSiteIds.length === 0)
        return { list: [], total: 0 }
      qb.andWhere('c.siteId IN (:...allowedSites)', { allowedSites: scope.allowedSiteIds })
    }
    if (dto.siteId)
      qb.andWhere('c.siteId = :siteId', { siteId: dto.siteId })
    if (dto.status !== undefined)
      qb.andWhere('c.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword)
      qb.andWhere('c.subject ILIKE :kw', { kw: `%${keyword}%` })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const channelIds = [...new Set(records.map(record => record.espChannelId))]
    const [channels, sites] = await Promise.all([
      channelIds.length > 0
        ? this.espChannelRepo.find({ where: { id: In(channelIds) } })
        : Promise.resolve([]),
      this.loadSiteMap(records.map(record => record.siteId)),
    ])
    const channelMap = new Map(channels.map(channel => [channel.id, channel]))

    return {
      list: records.map(record => ({
        id: record.id,
        espChannelId: record.espChannelId,
        espChannelName: channelMap.get(record.espChannelId)?.name,
        sendingDomain: channelMap.get(record.espChannelId)?.sendingDomain,
        siteId: record.siteId,
        siteName: sites.get(record.siteId)?.name,
        subject: record.subject,
        templateHtml: record.templateHtml,
        filterCriteria: record.filterCriteria,
        status: record.status,
        totalCount: record.totalCount,
        sentCount: record.sentCount,
        suppressedCount: record.suppressedCount,
        bouncedCount: record.bouncedCount,
        createTime: record.createTime.getTime(),
      })),
      total,
    }
  }

  /**
   * 创建授权群发批次（设计文档 §3.4）：
   * 1. 校验 ESP 通道存在且启用（严禁使用日常业务邮箱 SMTP 群发）；
   * 2. 显式清单规范化去重并过滤抑制名单（命中者直接记 SKIPPED_SUPPRESSED）；
   * 3. 批次与逐收件人 Outbox 任务同事务入队（mail.esp.batch_send，connectionKey=esp:{channelId}）；
   * 4. Worker 实际投递前一刻再次实时复核抑制名单。
   */
  async createCampaign(dto: MailCampaignCreateDto, userId: string): Promise<MailCampaignSendVo> {
    const channel = await this.espChannelRepo.findOne({ where: { id: dto.espChannelId } })
    if (!channel) {
      throw businessError(MailErrorCode.ESP_CHANNEL_NOT_EXISTS.message, {
        code: MailErrorCode.ESP_CHANNEL_NOT_EXISTS,
      })
    }
    if (!channel.isEnabled) {
      throw businessError('独立群发通道已停用，禁止投递', {
        code: MailErrorCode.ESP_CHANNEL_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const recipientEmails = [...new Set(
      (dto.recipientEmails ?? []).map(email => normalizeEmailAddress(email)).filter(Boolean),
    )]
    if (recipientEmails.length === 0) {
      throw businessError('群发收件人清单不能为空')
    }
    if (recipientEmails.length > MAIL_CAMPAIGN_MAX_RECIPIENTS) {
      throw businessError(`单批群发收件人不能超过 ${MAIL_CAMPAIGN_MAX_RECIPIENTS}`)
    }

    // 生成清单时的一重抑制过滤（排队窗口期间的二次核验由 Worker 发送前执行）
    const suppressed = await this.suppressionRepo.find({
      where: { email: In(recipientEmails) },
    })
    const suppressedEmails = new Set(suppressed.map(item => item.email))

    const sanitizedTemplate = sanitizeMailHtml(dto.templateHtml) ?? ''
    const now = new Date()

    const saved = await this.dataSource.transaction(async (manager) => {
      const campaign = await manager.getRepository(MailCampaignSendEntity).save(
        manager.getRepository(MailCampaignSendEntity).create({
          espChannelId: channel.id,
          siteId: dto.siteId,
          subject: dto.subject.trim(),
          templateHtml: sanitizedTemplate,
          filterCriteria: dto.filterCriteria ?? {},
          status: suppressedEmails.size === recipientEmails.length ? MAIL_CAMPAIGN_STATUS.COMPLETED : MAIL_CAMPAIGN_STATUS.QUEUED,
          totalCount: recipientEmails.length,
          sentCount: 0,
          suppressedCount: suppressedEmails.size,
          bouncedCount: 0,
          creator: userId,
          updater: userId,
        }),
      )

      const txRecipientRepo = manager.getRepository(MailCampaignRecipientEntity)
      for (const email of recipientEmails) {
        const isSuppressed = suppressedEmails.has(email)
        const recipient = await txRecipientRepo.save(
          txRecipientRepo.create({
            sendId: campaign.id,
            contactId: null,
            email,
            status: isSuppressed
              ? MAIL_CAMPAIGN_RECIPIENT_STATUS.SKIPPED_SUPPRESSED
              : MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING,
            espMessageId: null,
            lastEventAt: isSuppressed ? now : null,
            creator: userId,
            updater: userId,
          }),
        )

        if (!isSuppressed) {
          await this.outboxService.enqueue(
            {
              taskType: MAIL_OUTBOX_TASKS.ESP_BATCH_SEND,
              idempotencyKey: `mail:esp:${campaign.id}:${recipient.id}`,
              connectionKey: `esp:${channel.id}`,
              isOutbound: true,
              payload: { sendId: campaign.id, recipientId: recipient.id },
            },
            manager,
          )
        }
      }

      return campaign
    })

    return {
      id: saved.id,
      espChannelId: saved.espChannelId,
      espChannelName: channel.name,
      sendingDomain: channel.sendingDomain,
      siteId: saved.siteId,
      subject: saved.subject,
      templateHtml: saved.templateHtml,
      filterCriteria: saved.filterCriteria,
      status: saved.status,
      totalCount: saved.totalCount,
      sentCount: saved.sentCount,
      suppressedCount: saved.suppressedCount,
      bouncedCount: saved.bouncedCount,
      createTime: saved.createTime.getTime(),
    }
  }

  /** 取消排队中的群发批次（排队窗口一键取消：批次与未发收件人一并关闭并撤销队列任务） */
  async cancelCampaign(id: string, userId: string): Promise<void> {
    const campaign = await this.campaignRepo.findOne({ where: { id } })
    if (!campaign) {
      throw businessError(MailErrorCode.CAMPAIGN_NOT_EXISTS.message, {
        code: MailErrorCode.CAMPAIGN_NOT_EXISTS,
      })
    }
    if (campaign.status !== MAIL_CAMPAIGN_STATUS.QUEUED) {
      throw businessError(MailErrorCode.CAMPAIGN_CANCEL_FORBIDDEN.message, {
        code: MailErrorCode.CAMPAIGN_CANCEL_FORBIDDEN,
      })
    }

    campaign.status = MAIL_CAMPAIGN_STATUS.CANCELLED
    campaign.updater = userId
    await this.campaignRepo.save(campaign)

    const pendingRecipients = await this.recipientRepo.find({
      where: { sendId: campaign.id, status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING },
    })
    if (pendingRecipients.length > 0) {
      await this.recipientRepo.update(
        { sendId: campaign.id, status: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING },
        { status: MAIL_CAMPAIGN_RECIPIENT_STATUS.CANCELLED, updater: userId, updateTime: new Date() },
      )
    }

    // 撤销排队中的逐收件人投递任务（幂等键 mail:esp:{sendId}:{recipientId} 精确匹配）
    if (pendingRecipients.length > 0) {
      const idempotencyKeys = pendingRecipients.map(
        recipient => `mail:esp:${campaign.id}:${recipient.id}`,
      )
      const queuedTasks = await this.outboxTaskRepo.find({
        where: { idempotencyKey: In(idempotencyKeys) },
      })
      for (const task of queuedTasks)
        await this.outboxService.cancelTask(task.id, `群发批次已取消 [${userId}]`)
    }
  }

  /** 抑制名单分页 */
  async getSuppressionPage(dto: MailSuppressionPageDto): Promise<PageResult<MailSuppressionVo>> {
    const qb = this.suppressionRepo.createQueryBuilder('s').orderBy('s.suppressedAt', 'DESC')
    if (dto.reasonType !== undefined)
      qb.andWhere('s.reasonType = :reasonType', { reasonType: dto.reasonType })

    const keyword = dto.keyword?.trim()
    if (keyword)
      qb.andWhere('s.email ILIKE :kw', { kw: `%${keyword}%` })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(record => ({
        id: record.id,
        email: record.email,
        reasonType: record.reasonType,
        sourceDetail: record.sourceDetail,
        suppressedAt: record.suppressedAt.getTime(),
        createTime: record.createTime.getTime(),
      })),
      total,
    }
  }

  /** 新增抑制邮箱（规范化小写，已存在则更新原因） */
  async createSuppression(dto: MailSuppressionCreateDto, userId: string): Promise<MailSuppressionVo> {
    const email = normalizeEmailAddress(dto.email)
    const existing = await this.suppressionRepo.findOne({ where: { email } })
    if (existing) {
      existing.reasonType = dto.reasonType
      existing.sourceDetail = dto.sourceDetail ?? existing.sourceDetail
      existing.suppressedAt = new Date()
      existing.updater = userId
      const saved = await this.suppressionRepo.save(existing)
      return this.toSuppressionVo(saved)
    }

    const saved = await this.suppressionRepo.save(
      this.suppressionRepo.create({
        email,
        reasonType: dto.reasonType,
        sourceDetail: dto.sourceDetail ?? null,
        suppressedAt: new Date(),
        creator: userId,
        updater: userId,
      }),
    )
    return this.toSuppressionVo(saved)
  }

  /** 移除抑制邮箱（业务复核确认可再次触达时使用） */
  async deleteSuppression(id: string, userId: string): Promise<void> {
    const record = await this.suppressionRepo.findOne({ where: { id } })
    if (!record) {
      throw businessError(MailErrorCode.SUPPRESSION_NOT_EXISTS.message, {
        code: MailErrorCode.SUPPRESSION_NOT_EXISTS,
      })
    }
    record.updater = userId
    await this.suppressionRepo.save(record)
    await this.suppressionRepo.softRemove(record)
  }

  /**
   * ESP Webhook 回调处理（设计文档 §3.4）：强验签 → 乱序幂等落事件流 →
   * 抑制类事件实时写抑制名单 → 投递回执按终态优先级投影收件人状态。
   */
  async handleEspWebhook(input: {
    provider: string
    body: Record<string, unknown>
    signature: string | null | undefined
    timestamp: number | null | undefined
  }): Promise<MailEspWebhookResultVo> {
    const providerCode = input.provider.trim().toLowerCase()
    const channel = await this.espChannelRepo.findOne({ where: { providerCode } })
    // 通道不存在或未启用一律按验签失败拒绝，避免提供商枚举探测
    if (!channel?.isEnabled) {
      throw businessError(MailErrorCode.ESP_WEBHOOK_SIGNATURE_INVALID.message, {
        status: 401,
        code: MailErrorCode.ESP_WEBHOOK_SIGNATURE_INVALID,
      })
    }

    const secretPlain = this.credentialsCryptoService.decrypt(channel.webhookSecretEncrypted)
    const payloadString = JSON.stringify(input.body)
    const signatureValid = verifyEspWebhookSignature({
      secretPlain,
      payloadString,
      signature: input.signature,
      timestamp: input.timestamp,
    })
    if (!signatureValid) {
      throw businessError(MailErrorCode.ESP_WEBHOOK_SIGNATURE_INVALID.message, {
        status: 401,
        code: MailErrorCode.ESP_WEBHOOK_SIGNATURE_INVALID,
      })
    }

    const eventType = (readWebhookString(input.body, 'event') || readWebhookString(input.body, 'type'))
      .trim().toUpperCase()
    const email = normalizeEmailAddress(readWebhookString(input.body, 'email'))
    const externalEventId = (
      readWebhookString(input.body, 'event_id')
      || readWebhookString(input.body, 'eventId')
      || `${eventType}:${email}:${input.timestamp ?? ''}`
    ).slice(0, 160)
    const espMessageId = readWebhookString(input.body, 'message_id').slice(0, 160) || null
    const occurredAt = typeof input.timestamp === 'number' ? new Date(input.timestamp) : new Date()

    return this.dataSource.transaction<MailEspWebhookResultVo>(async (manager) => {
    // 同一通道串行判重，失败时事件及所有投影一起回滚。
      await manager.getRepository(MailEspChannelEntity).findOne({ where: { id: channel.id }, lock: { mode: 'pessimistic_write' } })
      const events = manager.getRepository(MailEspWebhookEventEntity)
      // 乱序幂等：同 (provider, externalEventId) 重复回调直接幂等返回
      const existingEvent = await events.findOne({
        where: { providerCode, externalEventId },
      })
      if (existingEvent)
        return { received: true, duplicate: true }

      await events.save(
        events.create({
          providerCode,
          externalEventId,
          eventType: eventType || 'UNKNOWN',
          email,
          rawPayload: input.body,
          occurredAt,
        }),
      )

      // 抑制类事件：立即写全局抑制名单（退订/硬退信/投诉）
      const suppressionReason = mapEspEventToSuppressionReason(eventType)
      if (suppressionReason !== null && email) {
        await this.upsertSuppression(manager, email, suppressionReason, `esp-webhook:${providerCode}:${externalEventId}`)
      }

      // 投递回执投影：终态优先级不倒退（先 BOUNCED 后迟到的 PROCESSED 不回退）
      const targetStatus = mapEspEventToRecipientStatus(eventType)
      if (targetStatus !== null) {
        await this.projectRecipientStatus(manager, {
          channelId: channel.id,
          espMessageId,
          email,
          targetStatus,
          lastEventAt: occurredAt,
          eventType,
        })
      }

      return { received: true }
    })
  }

  /** Webhook 投递结果投影：优先按 espMessageId 精确反查，缺失时按邮箱回退匹配待完成批次 */
  private async projectRecipientStatus(manager: EntityManager, input: {
    channelId: string
    espMessageId: string | null
    email: string
    targetStatus: number
    lastEventAt: Date
    eventType: string
  }): Promise<void> {
    const recipients = manager.getRepository(MailCampaignRecipientEntity)
    const sendId = Raw(column => `${column} IN (SELECT id FROM mail_campaign_send WHERE esp_channel_id = :channelId AND deleted_at IS NULL)`,
      { channelId: input.channelId })
    let recipient: MailCampaignRecipientEntity | null = null

    if (input.espMessageId) {
      recipient = await recipients.findOne({
        lock: { mode: 'pessimistic_write' },
        where: { sendId, espMessageId: input.espMessageId },
      })
    }
    if (!input.espMessageId && input.email) {
      recipient = await recipients.findOne({
        lock: { mode: 'pessimistic_write' },
        where: {
          sendId,
          email: input.email,
          status: In([
            MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING,
            MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP,
            MAIL_CAMPAIGN_RECIPIENT_STATUS.DELIVERED,
          ]),
        },
        order: { lastEventAt: 'DESC' },
      })
    }
    if (!recipient)
      return

    const projected = resolveRecipientStatusProjection(recipient.status, input.targetStatus)
    if (projected === recipient.status && input.targetStatus !== MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING)
      return

    const previousStatus = recipient.status
    recipient.status = projected
    recipient.lastEventAt = input.lastEventAt
    await recipients.save(recipient)

    if (
      projected === MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED
      && previousStatus !== MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED
    ) {
      await manager.getRepository(MailCampaignSendEntity).increment({ id: recipient.sendId }, 'bouncedCount', 1)
    }
    await completeCampaign(manager, recipient.sendId)
  }

  /** 抑制名单写入（Webhook 来源），已存在时保留最早抑制时刻 */
  private async upsertSuppression(manager: EntityManager, email: string, reasonType: number, sourceDetail: string): Promise<void> {
    const suppression = manager.getRepository(MailSuppressionListEntity)
    const normalized = normalizeEmailAddress(email)
    const existing = await suppression.findOne({ where: { email: normalized } })
    if (existing) {
      existing.reasonType = reasonType
      existing.sourceDetail = sourceDetail.slice(0, 255)
      await suppression.save(existing)
      return
    }

    await suppression.save(
      suppression.create({
        email: normalized,
        reasonType,
        sourceDetail: sourceDetail.slice(0, 255),
        suppressedAt: new Date(),
      }),
    )
  }

  private toSuppressionVo(entity: MailSuppressionListEntity): MailSuppressionVo {
    return {
      id: entity.id,
      email: entity.email,
      reasonType: entity.reasonType,
      sourceDetail: entity.sourceDetail,
      suppressedAt: entity.suppressedAt.getTime(),
      createTime: entity.createTime.getTime(),
    }
  }

  private async loadSiteMap(ids: string[]): Promise<Map<string, CmsSiteEntity>> {
    const uniqueIds = [...new Set(ids.filter(Boolean))]
    if (uniqueIds.length === 0)
      return new Map()
    const records = await this.siteRepo.find({ where: { id: In(uniqueIds) } })
    return new Map(records.map(record => [record.id, record]))
  }
}

/** 读取 Webhook 载荷中的字符串字段（非字符串一律按缺失处理，防对象串化泄漏） */
function readWebhookString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  return typeof value === 'string' ? value.trim() : ''
}
