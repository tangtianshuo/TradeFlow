/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 锁定群发批次，全部收件人终态后完成
 */
import { In } from 'typeorm'
import type { EntityManager } from 'typeorm'

import { MailCampaignRecipientEntity } from '../entities/mail-campaign-recipient.entity'
import { MailCampaignSendEntity } from '../entities/mail-campaign-send.entity'
import { MAIL_CAMPAIGN_RECIPIENT_STATUS, MAIL_CAMPAIGN_STATUS } from '../mail.constants'

export async function completeCampaign(manager: EntityManager, id: string) {
  const repo = manager.getRepository(MailCampaignSendEntity)
  const campaign = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })
  if (!campaign || (campaign.status !== MAIL_CAMPAIGN_STATUS.SENDING && campaign.status !== MAIL_CAMPAIGN_STATUS.QUEUED))
    return
  const pending = await manager.getRepository(MailCampaignRecipientEntity).count({
    where: { sendId: id, status: In([MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING, MAIL_CAMPAIGN_RECIPIENT_STATUS.SENT_TO_ESP]) },
  })
  if (!pending) {
    campaign.status = MAIL_CAMPAIGN_STATUS.COMPLETED
    await repo.save(campaign)
  }
}
