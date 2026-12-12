/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘私有附件异步安全扫描处理器（crm.attachment.scan）：校验扩展名、魔数与可执行载荷特征
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import {
  CRM_ATTACHMENT_MAX_BYTES,
  CRM_ATTACHMENT_SCAN_STATUS,
  CRM_OUTBOX_TASKS,
} from '../crm.constants'
import { scanAttachmentBuffer } from '../crm.utils'
import { CrmInquiryAttachmentEntity } from '../entities/crm-inquiry-attachment.entity'

@Injectable()
export class CrmAttachmentScanHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(CrmAttachmentScanHandler.name)
  readonly taskType = CRM_OUTBOX_TASKS.ATTACHMENT_SCAN

  constructor(
    @InjectRepository(CrmInquiryAttachmentEntity)
    private readonly attachmentRepo: Repository<CrmInquiryAttachmentEntity>,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const attachmentId = typeof task.payload?.attachmentId === 'string'
      ? task.payload.attachmentId
      : ''
    if (!attachmentId)
      throw new Error('附件扫描任务缺少 attachmentId')

    const attachment = await this.attachmentRepo.findOne({ where: { id: attachmentId } })
    if (!attachment) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '附件记录不存在或已删除' },
      }
    }

    if (attachment.scanStatus !== CRM_ATTACHMENT_SCAN_STATUS.PENDING) {
      return {
        outcome: 'succeeded',
        result: {
          deduplicated: true,
          scanStatus: attachment.scanStatus,
          scanDetail: attachment.scanDetail,
        },
      }
    }

    const buffer = await this.storageService.getObject(attachment.storageKey)
    if (buffer.length > CRM_ATTACHMENT_MAX_BYTES) {
      attachment.scanStatus = CRM_ATTACHMENT_SCAN_STATUS.QUARANTINED
      attachment.scanDetail = `附件体积 ${buffer.length} 超过最大限制 ${CRM_ATTACHMENT_MAX_BYTES} 字节`
      await this.attachmentRepo.save(attachment)
      return {
        outcome: 'succeeded',
        result: {
          attachmentId: attachment.id,
          scanStatus: attachment.scanStatus,
          scanDetail: attachment.scanDetail,
        },
      }
    }

    const scanResult = scanAttachmentBuffer(attachment.fileName, buffer)
    attachment.scanStatus = scanResult.safe
      ? CRM_ATTACHMENT_SCAN_STATUS.SAFE
      : CRM_ATTACHMENT_SCAN_STATUS.QUARANTINED
    attachment.scanDetail = scanResult.reason
    await this.attachmentRepo.save(attachment)

    if (!scanResult.safe) {
      this.logger.warn(
        `询盘附件安全扫描拦截并隔离 [attachmentId=${attachment.id}, file=${attachment.fileName}]：${scanResult.reason}`,
      )
    }

    return {
      outcome: 'succeeded',
      result: {
        attachmentId: attachment.id,
        scanStatus: attachment.scanStatus,
        detectedType: scanResult.detectedType,
        scanDetail: attachment.scanDetail,
      },
    }
  }
}
