/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 邮箱收信周期任务来源：为启用收信的物理邮箱按 5 分钟窗口幂等入队 mail.imap.sync，与手动触发共用幂等键格式
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Not } from 'typeorm'
import type { Repository } from 'typeorm'

import type { PeriodicTaskDraft, OutboxPeriodicSource } from '../../../worker/periodic-task.interface'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MAIL_HEALTH_STATUS, MAIL_OUTBOX_TASKS } from '../mail.constants'

/** 邮箱自动收信周期：5 分钟 */
const MAILBOX_SYNC_INTERVAL_MS = 5 * 60 * 1000

@Injectable()
export class MailboxSyncPeriodicSource implements OutboxPeriodicSource {
  readonly name = 'mailbox-sync'

  constructor(
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
  ) {}

  async listDueTasks(now: Date): Promise<PeriodicTaskDraft[]> {
    const mailboxes = await this.mailboxRepo.find({
      where: { isEnabled: true, healthStatus: Not(MAIL_HEALTH_STATUS.CREDENTIAL_ERROR) },
    })

    // 5 分钟对齐的分钟桶，与手动 syncNow 的键格式一致（mail:imap:{mailboxId}:{bucket}），
    // 同一窗口内手动触发与自动调度互相去重，不重复排队
    const floored = Math.floor(now.getTime() / MAILBOX_SYNC_INTERVAL_MS) * MAILBOX_SYNC_INTERVAL_MS
    const bucket = new Date(floored).toISOString().slice(0, 16)

    // 文件夹清单不随任务携带，由处理器经 resolveSyncFolders 按邮箱实时解析
    return mailboxes.map(mailbox => ({
      taskType: MAIL_OUTBOX_TASKS.IMAP_SYNC,
      idempotencyKey: `mail:imap:${mailbox.id}:${bucket}`,
      connectionKey: `mailbox:${mailbox.id}`,
      isOutbound: false,
      payload: { mailboxId: mailbox.id, manual: false },
    }))
  }
}
