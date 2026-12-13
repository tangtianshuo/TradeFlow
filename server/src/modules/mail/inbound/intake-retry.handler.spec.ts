import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailIntakeRetryHandler } from './intake-retry.handler'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmIntakeService } from '../../crm/intake/intake.service'
import { MailMessageEntity } from '../entities/mail-message.entity'

function buildTask(payload: Record<string, unknown>): OutboxTaskEntity {
  const task = new OutboxTaskEntity()
  task.id = 'retry-task-1'
  task.taskType = 'mail.inbound.intake_retry'
  task.idempotencyKey = 'mail:intake:msg-1'
  task.payload = payload
  task.isOutbound = false
  return task
}

describe('MailIntakeRetryHandler', () => {
  let messageRepo: { findOne: jest.Mock<() => Promise<MailMessageEntity | null>> }
  let inquiryRepo: { findOne: jest.Mock<() => Promise<CrmInquiryEntity | null>> }
  let crmIntakeService: {
    intake: jest.Mock<() => Promise<{ inquiryId: string, inquiryNo: string, assignmentStatus: number, deduplicated: boolean }>>
  }
  let handler: MailIntakeRetryHandler

  beforeEach(() => {
    messageRepo = { findOne: jest.fn<() => Promise<MailMessageEntity | null>>().mockResolvedValue(null) }
    inquiryRepo = { findOne: jest.fn<() => Promise<CrmInquiryEntity | null>>().mockResolvedValue(null) }
    crmIntakeService = {
      intake: jest.fn<() => Promise<{ inquiryId: string, inquiryNo: string, assignmentStatus: number, deduplicated: boolean }>>()
        .mockResolvedValue({ inquiryId: 'inq-1', inquiryNo: 'INQ-1', assignmentStatus: 0, deduplicated: false }),
    }
    handler = new MailIntakeRetryHandler(
      messageRepo as unknown as Repository<MailMessageEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      crmIntakeService as unknown as CrmIntakeService,
    )
  })

  it('缺少 mailMessageId 或 siteId 的任务应抛错进入退避重试', async () => {
    await expect(handler.handle(buildTask({ mailMessageId: 'msg-1' }))).rejects.toThrow('缺少')
    expect(crmIntakeService.intake).not.toHaveBeenCalled()
  })

  it('该邮件已产生询盘时直接跳过，不再重复受理', async () => {
    inquiryRepo.findOne.mockResolvedValueOnce({ id: 'inq-1' } as CrmInquiryEntity)

    const outcome = await handler.handle(buildTask({ mailMessageId: 'msg-1', siteId: 'site-1' }))

    expect(outcome).toEqual({
      outcome: 'succeeded',
      result: { skipped: true, reason: '该邮件已产生询盘', inquiryId: 'inq-1' },
    })
    expect(crmIntakeService.intake).not.toHaveBeenCalled()
  })

  it('邮件记录不存在时应跳过并标记成功（避免无意义退避）', async () => {
    const outcome = await handler.handle(buildTask({ mailMessageId: 'gone', siteId: 'site-1' }))
    expect(outcome).toEqual({
      outcome: 'succeeded',
      result: { skipped: true, reason: '邮件记录不存在' },
    })
  })

  it('应按邮件内容重建受理输入并携带站点、来源邮件与时间', async () => {
    messageRepo.findOne.mockResolvedValueOnce({
      id: 'msg-1',
      fromAddress: 'Buyer@Example.com',
      subject: '询盘：不锈钢法兰',
      bodyText: '请报 500 件',
      sentOrReceivedAt: new Date('2026-12-13T08:00:00Z'),
    } as MailMessageEntity)

    const outcome = await handler.handle(buildTask({
      mailMessageId: 'msg-1',
      siteId: 'site-1',
      actorId: 'user-1',
      preferredOwnerId: 'owner-1',
    }))

    expect(outcome).toEqual({
      outcome: 'succeeded',
      result: { inquiryId: 'inq-1', retried: true },
    })
    expect(crmIntakeService.intake).toHaveBeenCalledWith(expect.objectContaining({
      siteId: 'site-1',
      email: 'buyer@example.com',
      fullName: 'buyer',
      messageBody: '请报 500 件',
      sourceMailMessageId: 'msg-1',
      actorId: 'user-1',
      preferredOwnerId: 'owner-1',
      receivedAt: new Date('2026-12-13T08:00:00Z'),
    }))
  })

  it('受理仍失败时应抛错交由 Outbox 退避直至 DEAD 人工核查', async () => {
    messageRepo.findOne.mockResolvedValueOnce({
      id: 'msg-1',
      fromAddress: 'buyer@example.com',
      subject: '询盘',
      bodyText: null,
      sentOrReceivedAt: new Date(),
    } as MailMessageEntity)
    crmIntakeService.intake.mockRejectedValueOnce(new Error('分单规则缺失'))

    await expect(handler.handle(buildTask({ mailMessageId: 'msg-1', siteId: 'site-1' })))
      .rejects.toThrow('分单规则缺失')
  })
})
