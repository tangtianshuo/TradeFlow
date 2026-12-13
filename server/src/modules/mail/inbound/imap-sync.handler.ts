/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮箱增量同步 Outbox 处理器（mail.imap.sync）：游标推进、UIDVALIDITY 变更重置、凭据异常隔离与回溯窗口
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { MailInboundService } from './inbound.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { MailFolderCursorEntity } from '../entities/mail-folder-cursor.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MAIL_HEALTH_STATUS } from '../mail.constants'
import { MailMailboxService } from '../mailbox/mailbox.service'
import { MAIL_IMAP_CLIENT, type MailImapClient } from '../transport/mail-clients'

@Injectable()
export class MailImapSyncHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(MailImapSyncHandler.name)
  readonly taskType = 'mail.imap.sync'

  constructor(
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(MailFolderCursorEntity)
    private readonly cursorRepo: Repository<MailFolderCursorEntity>,
    private readonly mailboxService: MailMailboxService,
    private readonly inboundService: MailInboundService,
    @Inject(MAIL_IMAP_CLIENT)
    private readonly imapClient: MailImapClient,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const mailboxId = typeof task.payload?.mailboxId === 'string' ? task.payload.mailboxId : ''
    const manual = task.payload?.manual === true
    if (!mailboxId)
      throw new Error('邮箱同步任务缺少 mailboxId')

    const mailbox = await this.mailboxRepo.findOne({ where: { id: mailboxId } })
    if (!mailbox?.isEnabled) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '物理邮箱不存在或已停用' },
      }
    }

    // 凭据隔离：自动轮询不再重试被隔离邮箱（手动 sync-now 已先解除隔离）
    if (!manual && mailbox.healthStatus === MAIL_HEALTH_STATUS.CREDENTIAL_ERROR) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '邮箱凭据异常已隔离，跳过自动同步' },
      }
    }

    const folders = Array.isArray(task.payload?.folders)
      ? (task.payload.folders as unknown[]).filter((item): item is string => typeof item === 'string')
      : this.mailboxService.resolveSyncFolders(mailbox)
    const config = this.mailboxService.buildTransportConfig(mailbox)
    const selfAddresses = await this.mailboxService.getSelfAddresses(mailbox.id)

    const folderStats: Record<string, unknown> = {}
    for (const folder of folders) {
      folderStats[folder] = await this.syncOneFolder({ mailbox, folder, config, selfAddresses })
    }

    await this.mailboxService.recordSyncSuccess(mailbox.id)
    return {
      outcome: 'succeeded',
      result: { mailboxId: mailbox.id, folders: folderStats },
    }
  }

  /** 单文件夹同步：游标读取 → UIDVALIDITY 校验 → 拉取 → 落库 → 推进游标 */
  private async syncOneFolder(input: {
    mailbox: MailMailboxEntity
    folder: string
    config: ReturnType<MailMailboxService['buildTransportConfig']>
    selfAddresses: string[]
  }): Promise<Record<string, unknown>> {
    const cursor = await this.ensureCursor(input.mailbox.id, input.folder)

    const serverUidValidity = await this.imapClient.getUidValidity(input.config, input.folder)
    if (serverUidValidity === null) {
      throw new Error(`IMAP 文件夹不存在或不可读：${input.folder}`)
    }

    let lastUid = Number(cursor.lastUid) || 0
    if (cursor.uidValidity !== String(serverUidValidity)) {
      // UIDVALIDITY 变更：重置游标并仅按回溯窗口拉取，靠消息指纹去重兜底
      this.logger.warn(
        `UIDVALIDITY 变更重置游标 [mailbox=${input.mailbox.emailAddress}, folder=${input.folder}, ${cursor.uidValidity} → ${String(serverUidValidity)}]`,
      )
      cursor.uidValidity = String(serverUidValidity)
      cursor.lastUid = '0'
      lastUid = 0
      await this.cursorRepo.save(cursor)
    }

    const lookbackDays = lastUid === 0 ? input.mailbox.initialLookbackDays : null
    // 首次接入或游标重置时按回溯窗口收敛拉取范围，防止一次加载全量历史邮件
    const sinceDate = lookbackDays
      ? new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000)
      : undefined
    const messages = await this.imapClient.fetchSince({
      ...input.config,
      folder: input.folder,
      lastUid,
      sinceDate,
    })

    const stats = await this.inboundService.syncFolder({
      mailbox: input.mailbox,
      folder: input.folder,
      selfAddresses: input.selfAddresses,
      messages,
    })

    // 全部落库成功后才推进游标（先持久化再推进，见设计文档 §3.2）
    const maxUid = messages.reduce((acc, msg) => Math.max(acc, msg.uid), lastUid)
    cursor.lastUid = String(maxUid)
    cursor.lastPolledAt = new Date()
    await this.cursorRepo.save(cursor)

    return {
      fetched: stats.fetched,
      duplicates: stats.duplicates,
      archived: stats.archived,
      pendingConfirm: stats.pendingConfirm,
      lookbackDays,
      lastUid: cursor.lastUid,
    }
  }

  private async ensureCursor(mailboxId: string, folder: string): Promise<MailFolderCursorEntity> {
    const existing = await this.cursorRepo.findOne({
      where: { mailboxId, folderName: folder },
    })
    if (existing)
      return existing

    return this.cursorRepo.save(
      this.cursorRepo.create({
        mailboxId,
        folderName: folder,
        uidValidity: '0',
        lastUid: '0',
        lastPolledAt: null,
      }),
    )
  }
}
