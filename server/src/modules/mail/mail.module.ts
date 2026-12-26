/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（mail）模块装配：注册实体、权限点、传输客户端、CrmMailPort 反向注册、Worker 处理器与附件访问策略
 */
import { Inject, Module, OnModuleInit, Optional } from '@nestjs/common'
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { MailCampaignController } from './campaign/campaign.controller'
import { MailCampaignService } from './campaign/campaign.service'
import { MailEspWebhookPublicController } from './campaign/esp-webhook-public.controller'
import { MailEspBatchSendHandler } from './delivery/esp-batch-send.handler'
import { MailSmtpSendHandler } from './delivery/smtp-send.handler'
import { MailAttachmentEntity } from './entities/mail-attachment.entity'
import { MailCampaignRecipientEntity } from './entities/mail-campaign-recipient.entity'
import { MailCampaignSendEntity } from './entities/mail-campaign-send.entity'
import { MailEspChannelEntity } from './entities/mail-esp-channel.entity'
import { MailEspWebhookEventEntity } from './entities/mail-esp-webhook-event.entity'
import { MailFolderCursorEntity } from './entities/mail-folder-cursor.entity'
import { MailInboundRecordEntity } from './entities/mail-inbound-record.entity'
import { MailMailboxEntity } from './entities/mail-mailbox.entity'
import { MailMessageEntity } from './entities/mail-message.entity'
import { MailRouteRuleEntity } from './entities/mail-route-rule.entity'
import { MailSenderIdentityEntity } from './entities/mail-sender-identity.entity'
import { MailSuppressionListEntity } from './entities/mail-suppression-list.entity'
import { MailThreadEntity } from './entities/mail-thread.entity'
import { MailUnassignedQueueEntity } from './entities/mail-unassigned-queue.entity'
import { MailImapSyncHandler } from './inbound/imap-sync.handler'
import { MailInboundService } from './inbound/inbound.service'
import { MailIntakeRetryHandler } from './inbound/intake-retry.handler'
import { MailCrmPortService } from './mail-crm-port.service'
import {
  MAIL_ATTACHMENTS_PREFIX,
  MAIL_ATTACHMENT_SCAN_STATUS,
} from './mail.constants'
import { MailboxSyncPeriodicSource } from './mailbox/mailbox-periodic.source'
import { MailMailboxController } from './mailbox/mailbox.controller'
import { MailMailboxService } from './mailbox/mailbox.service'
import { MailMessageController } from './message/message.controller'
import { MailMessageService } from './message/message.service'
import { MAIL_MODULE_NAME, MAIL_PERMISSIONS, MAIL_PERMISSION_CODES } from './permissions'
import { MailRouteController } from './route/route.controller'
import { MailRouteService } from './route/route.service'
import {
  HttpEspClient,
  ImapFlowMailClient,
  MAIL_ESP_CLIENT,
  MAIL_IMAP_CLIENT,
  MAIL_SMTP_CLIENT,
  NodemailerSmtpClient,
} from './transport/mail-clients'
import { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import { AiApprovalEntity } from '../ai/entities/ai-approval.entity'
import { AiWorkerEntity } from '../ai/entities/ai-worker.entity'
import { CmsSiteEntity } from '../cms/entities/cms-site.entity'
import { CrmMailPortRegistry } from '../crm/crm-ports.registry'
import { CrmModule } from '../crm/crm.module'
import { CrmAccountEntity } from '../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../crm/entities/crm-activity-log.entity'
import { CrmContactEntity } from '../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../crm/entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../crm/entities/crm-todo.entity'
import { CrmIntakeService } from '../crm/intake/intake.service'
import { LetterPolicy } from '../growth/prospect/letter-policy'
import { NotificationModule } from '../notification/notification.module'
import { UserEntity } from '../system/entities/user.entity'
import { PermissionService } from '../system/permission.service'
import { PermissionRegistry } from '../system/permissions'
import { SiteScopeService } from '../system/scope/site-scope.service'
import { StorageAccessPolicyRegistry } from '../system/storage/storage-access-policy.registry'

const MAIL_ENTITIES = [
  MailMailboxEntity,
  MailRouteRuleEntity,
  MailSenderIdentityEntity,
  MailFolderCursorEntity,
  MailThreadEntity,
  MailMessageEntity,
  MailInboundRecordEntity,
  MailUnassignedQueueEntity,
  MailAttachmentEntity,
  MailEspChannelEntity,
  MailSuppressionListEntity,
  MailCampaignSendEntity,
  MailCampaignRecipientEntity,
  MailEspWebhookEventEntity,
  AiApprovalEntity,
  AiWorkerEntity,
  CmsSiteEntity,
  UserEntity,
  CrmAccountEntity,
  CrmActivityLogEntity,
  CrmContactEntity,
  CrmInquiryEntity,
  CrmOpportunityEntity,
  CrmTodoEntity,
  OutboxTaskEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(MAIL_ENTITIES), CrmModule, NotificationModule],
  controllers: [
    MailMailboxController,
    MailRouteController,
    MailMessageController,
    MailCampaignController,
    MailEspWebhookPublicController,
  ],
  providers: [
    LetterPolicy,
    MailMailboxService,
    MailRouteService,
    MailMessageService,
    MailCampaignService,
    MailInboundService,
    MailCrmPortService,
    MailboxSyncPeriodicSource,
    MailImapSyncHandler,
    MailIntakeRetryHandler,
    MailSmtpSendHandler,
    MailEspBatchSendHandler,
    ImapFlowMailClient,
    NodemailerSmtpClient,
    HttpEspClient,
    { provide: MAIL_IMAP_CLIENT, useExisting: ImapFlowMailClient },
    { provide: MAIL_SMTP_CLIENT, useExisting: NodemailerSmtpClient },
    { provide: MAIL_ESP_CLIENT, useExisting: HttpEspClient },
  ],
  exports: [
    LetterPolicy,
    TypeOrmModule,
    MailMailboxService,
    MailMessageService,
    MailCampaignService,
    MailCrmPortService,
    MailboxSyncPeriodicSource,
    MailInboundService,
    MailImapSyncHandler,
    MailIntakeRetryHandler,
    MailSmtpSendHandler,
    MailEspBatchSendHandler,
  ],
})
export class MailModule implements OnModuleInit {
  constructor(
    @InjectRepository(MailAttachmentEntity)
    private readonly attachmentRepo: Repository<MailAttachmentEntity>,
    @InjectRepository(MailThreadEntity)
    private readonly threadRepo: Repository<MailThreadEntity>,
    @Inject(CrmIntakeService)
    private readonly crmIntakeService: CrmIntakeService,
    private readonly crmPortAdapter: MailCrmPortService,
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
    @Optional()
    private readonly storageAccessPolicyRegistry?: StorageAccessPolicyRegistry,
    @Optional()
    private readonly permissionService?: PermissionService,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
    @Optional()
    private readonly crmMailPortRegistry?: CrmMailPortRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: MAIL_MODULE_NAME,
        points: MAIL_PERMISSIONS,
      })
    }

    // 反向注册 CRM 邮件端口（crm-ports.registry 契约：由 MailModule 在启动期注入能力）
    this.crmMailPortRegistry?.register(this.crmPortAdapter)

    this.registerAttachmentAccessPolicy()
  }

  /** 邮件附件受控下载策略：查询权限 + 扫描安全 + 数据范围校验（fail-closed） */
  private registerAttachmentAccessPolicy(): void {
    if (!this.storageAccessPolicyRegistry || !this.permissionService || !this.siteScopeService)
      return

    const permissionService = this.permissionService
    const siteScopeService = this.siteScopeService

    this.storageAccessPolicyRegistry.register({
      prefix: MAIL_ATTACHMENTS_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(MAIL_PERMISSION_CODES.MESSAGE_QUERY))
          return false

        const attachment = await this.attachmentRepo.findOne({ where: { storageKey: key } })
        if (attachment?.scanStatus !== MAIL_ATTACHMENT_SCAN_STATUS.SAFE)
          return false

        const message = await this.attachmentRepo.manager
          .getRepository(MailMessageEntity)
          .findOne({ where: { id: attachment.messageId } })
        const thread = message
          ? await this.threadRepo.findOne({ where: { id: message.threadId } })
          : null

        try {
          await siteScopeService.assertRecordAccess(userId, {
            siteId: attachment.siteId,
            ownerId: thread?.ownerId ?? null,
            creatorId: thread?.creator ?? null,
          })
          return true
        }
        catch {
          return false
        }
      },
    })
  }
}
