import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailboxSyncPeriodicSource } from './mailbox-periodic.source'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MAIL_HEALTH_STATUS } from '../mail.constants'

function makeMailbox(overrides: Partial<MailMailboxEntity> = {}): MailMailboxEntity {
  const mailbox = new MailMailboxEntity()
  mailbox.id = overrides.id ?? 'mb-1'
  mailbox.emailAddress = overrides.emailAddress ?? 'sales@example.com'
  mailbox.isEnabled = overrides.isEnabled ?? true
  mailbox.healthStatus = overrides.healthStatus ?? MAIL_HEALTH_STATUS.HEALTHY
  return mailbox
}

describe('MailboxSyncPeriodicSource', () => {
  let mailboxRepo: {
    find: jest.Mock<() => Promise<MailMailboxEntity[]>>
  }
  let source: MailboxSyncPeriodicSource

  beforeEach(() => {
    mailboxRepo = { find: jest.fn<() => Promise<MailMailboxEntity[]>>().mockResolvedValue([]) }
    source = new MailboxSyncPeriodicSource(mailboxRepo as unknown as Repository<MailMailboxEntity>)
  })

  it('仅启用的邮箱入队，键与手动触发同格式并对齐 5 分钟窗口', async () => {
    mailboxRepo.find.mockResolvedValueOnce([
      makeMailbox({ id: 'mb-1' }),
      makeMailbox({ id: 'mb-2' }),
    ])

    const drafts = await source.listDueTasks(new Date('2026-12-13T08:07:32Z'))
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toEqual({
      taskType: 'mail.imap.sync',
      idempotencyKey: 'mail:imap:mb-1:2026-12-13T08:05',
      connectionKey: 'mailbox:mb-1',
      isOutbound: false,
      payload: { mailboxId: 'mb-1', manual: false },
    })
    const criteria = (mailboxRepo.find.mock.calls as unknown as [[{ where: Record<string, unknown> }]])[0][0]
    expect(criteria.where.isEnabled).toBe(true)
    // 凭据异常邮箱被 Not 排除（FindOperator 包装）
    expect(criteria.where.healthStatus).toEqual(expect.objectContaining({ type: 'not' }))
  })

  it('同窗口重复调用产出相同幂等键（由唯一键去重）', async () => {
    mailboxRepo.find.mockResolvedValue([makeMailbox({ id: 'mb-1' })])
    const first = await source.listDueTasks(new Date('2026-12-13T08:05:00Z'))
    const second = await source.listDueTasks(new Date('2026-12-13T08:09:59Z'))
    expect(first[0]?.idempotencyKey).toBe(second[0]?.idempotencyKey)
  })
})
