/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 群发逐收件人投递 Outbox 处理器（mail.esp.batch_send）：批次复核、发送前抑制二次核验、ESP 投递与计数投影
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Raw } from 'typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { completeCampaign } from '../campaign/complete-campaign'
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
import { mapEspEventToRecipientStatus, resolveRecipientStatusProjection } from '../mail.utils'
import type { MailEspClient } from '../transport/mail-clients'
import { MAIL_ESP_CLIENT } from '../transport/mail-clients'

@Injectable()
export class MailEspBatchSendHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(MailEspBatchSendHandler.name)
  readonly taskType = MAIL_OUTBOX_TASKS.ESP_BATCH_SEND

  constructor(
    @InjectRepository(MailCampaignSendEntity)
    private readonly campaignRepo: Repository<MailCampaignSendEntity>,
    @InjectRepository(MailCampaignRecipientEntity)
    private readonly recipientRepo: Repository<MailCampaignRecipientEntity>,
    @InjectRepository(MailEspChannelEntity)
    private readonly espChannelRepo: Repository<MailEspChannelEntity>,
    @InjectRepository(MailSuppressionListEntity)
    private readonly suppressionRepo: Repository<MailSuppressionListEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    @Inject(MAIL_ESP_CLIENT)
    private readonly espClient: MailEspClient,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const sendId = typeof task.payload?.sendId === 'string' ? task.payload.sendId : ''
    const recipientId = typeof task.payload?.recipientId === 'string' ? task.payload.recipientId : ''
    if (!sendId || !recipientId)
      throw new Error('群发投递任务缺少 sendId 或 recipientId')

    const campaign = await this.campaignRepo.findOne({ where: { id: sendId } })
    if (!campaign) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '群发批次不存在' } }
    }
    // 排队窗口取消或已完成批次：跳过不再投递
    if (campaign.status === MAIL_CAMPAIGN_STATUS.CANCELLED) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '群发批次已取消' } }
    }

    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } })
    if (recipient?.status !== MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING) {
      return {
        outcome: 'succeeded',
        result: {
          skipped: true,
          reason: `收件人状态复核拦截（当前状态 ${recipient?.status ?? '不存在'}）`,
        },
      }
    }

    const channel = await this.espChannelRepo.findOne({ where: { id: campaign.espChannelId } })
    if (!channel?.isEnabled) {
      throw new Error('独立群发通道不存在或已停用，无法投递')
    }

    // 发送前一刻实时抑制复核：排队期间退订或投诉的收件人自动跳过（设计文档 §3.4）
    const suppressed = await this.suppressionRepo.findOne({ where: { email: recipient.email } })
    if (suppressed) {
      recipient.status = MAIL_CAMPAIGN_RECIPIENT_STATUS.SKIPPED_SUPPRESSED
      recipient.lastEventAt = new Date()
      await this.campaignRepo.manager.transaction(async (manager) => {
        await manager.getRepository(MailCampaignRecipientEntity).save(recipient)
        await manager.getRepository(MailCampaignSendEntity).increment({ id: campaign.id }, 'suppressedCount', 1)
        await completeCampaign(manager, campaign.id)
      })
      return {
        outcome: 'succeeded',
        result: { suppressed: true, email: recipient.email, reasonType: suppressed.reasonType },
      }
    }

    // 首个任务触发时将批次置为投递中
    if (campaign.status === MAIL_CAMPAIGN_STATUS.QUEUED) {
      await this.campaignRepo.update({ id: campaign.id, status: MAIL_CAMPAIGN_STATUS.QUEUED }, { status: MAIL_CAMPAIGN_STATUS.SENDING })
    }

    const apiKeyPlain = this.credentialsCryptoService.decrypt(channel.apiKeyEncrypted)
    const sendResult = await this.espClient.send({
      providerCode: channel.providerCode,
      apiKeyPlain,
      sendingDomain: channel.sendingDomain,
      fromEmail: channel.fromEmail,
      replyToEmail: channel.replyToEmail,
      toEmail: recipient.email,
      subject: campaign.subject,
      bodyHtml: campaign.templateHtml,
      customId: `mail:esp:${campaign.id}:${recipient.id}`,
    })

    recipient.status = MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP
    recipient.espMessageId = sendResult.espMessageId
    recipient.lastEventAt = new Date()
    await this.campaignRepo.manager.transaction(async (manager) => {
      // 与回调按相同顺序锁通道、收件人。网络调用已结束，先到的回执可从事件表补齐。
      await manager.getRepository(MailEspChannelEntity).findOne({ where: { id: channel.id }, lock: { mode: 'pessimistic_write' } })
      const recipients = manager.getRepository(MailCampaignRecipientEntity)
      const current = await recipients.findOne({ where: { id: recipient.id }, lock: { mode: 'pessimistic_write' } })
      if (!current || current.espMessageId)
        return
      if (current.status !== MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING)
        recipient.status = current.status
      if (recipient.espMessageId) {
        const events = await manager.getRepository(MailEspWebhookEventEntity).find({
          where: {
            providerCode: channel.providerCode,
            rawPayload: Raw(column => `btrim(${column} ->> 'message_id') = :messageId`, { messageId: recipient.espMessageId }),
          },
          select: { eventType: true, occurredAt: true },
          order: { createTime: 'ASC', id: 'ASC' },
        })
        for (const event of events) {
          const incoming = mapEspEventToRecipientStatus(event.eventType)
          if (incoming === null)
            continue
          const status = resolveRecipientStatusProjection(recipient.status, incoming)
          if (status !== recipient.status) {
            recipient.status = status
            recipient.lastEventAt = event.occurredAt ?? recipient.lastEventAt
          }
        }
        if (recipient.status === MAIL_CAMPAIGN_RECIPIENT_STATUS.HARD_BOUNCED && current.status !== recipient.status)
          await manager.getRepository(MailCampaignSendEntity).increment({ id: campaign.id }, 'bouncedCount', 1)
      }
      await recipients.save(recipient)
      await manager.getRepository(MailCampaignSendEntity).increment({ id: campaign.id }, 'sentCount', 1)
      await completeCampaign(manager, campaign.id)
    })

    return {
      outcome: 'succeeded',
      result: {
        sent: true,
        sendId: campaign.id,
        recipientId: recipient.id,
        espMessageId: sendResult.espMessageId,
      },
    }
  }
}
