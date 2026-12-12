import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailImapSyncHandler } from './imap-sync.handler'
import type { MailInboundService } from './inbound.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { MailFolderCursorEntity } from '../entities/mail-folder-cursor.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MAIL_HEALTH_STATUS } from '../mail.constants'
import type { MailMailboxService } from '../mailbox/mailbox.service'
import type { MailImapClient, ParsedImapMessage } from '../transport/mail-clients'

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
  }
}

function buildTask(mailboxId: string, manual = false): OutboxTaskEntity {
  return {
    id: 'task-1',
    payload: { mailboxId, folders: ['INBOX'], manual },
  } as unknown as OutboxTaskEntity
}

function buildParsed(uid: number): ParsedImapMessage {
  return {
    uid,
    rfcMessageId: `<mid-${uid}@example.com>`,
    inReplyTo: null,
    referencesIds: [],
    fromAddress: 'buyer@example.com',
    toAddresses: ['sales@brand.com'],
    ccAddresses: [],
    subject: '询价',
    bodyText: '正文',
    bodyHtml: null,
    headers: {},
    sentOrReceivedAt: new Date('2026-12-11T08:00:00Z'),
    attachments: [],
  }
}

describe('IMAP 增量同步处理器', () => {
  function buildHandler(overrides?: {
    cursor?: Partial<MailFolderCursorEntity> | null
    serverUidValidity?: bigint | null
    messages?: ParsedImapMessage[]
    healthStatus?: number
  }) {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({
      id: 'mb-1',
      emailAddress: 'sales@brand.com',
      isEnabled: true,
      healthStatus: overrides?.healthStatus ?? MAIL_HEALTH_STATUS.HEALTHY,
      initialLookbackDays: 7,
      syncSentEnabled: false,
    })

    const cursorRepo = createRepoMock<MailFolderCursorEntity>()
    const existingCursor = overrides?.cursor === null
      ? null
      : {
          mailboxId: 'mb-1',
          folderName: 'INBOX',
          uidValidity: '1000',
          lastUid: '100',
          lastPolledAt: null,
          ...overrides?.cursor,
        } as MailFolderCursorEntity
    ;(cursorRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existingCursor)
    const cursorSaveSpy = jest.spyOn(cursorRepo, 'save')

    const mailboxService = {
      resolveSyncFolders: jest.fn(() => ['INBOX']),
      buildTransportConfig: jest.fn(() => ({
        host: 'imap.brand.com',
        port: 993,
        tls: true,
        username: 'u',
        passwordPlain: 'p',
      })),
      getSelfAddresses: jest.fn(() => Promise.resolve([`sales@brand.com`])),
      recordSyncSuccess: jest.fn(() => Promise.resolve(undefined)),
    }

    const inboundService = {
      syncFolder: jest.fn(() => Promise.resolve({ folder: `INBOX`, fetched: 1, duplicates: 0, archived: 1, pendingConfirm: 0 })),
    }

    const imapClient = {
      getUidValidity: jest.fn(() => Promise.resolve(overrides?.serverUidValidity ?? 1000n)),
      fetchSince: jest.fn(() => Promise.resolve(overrides?.messages ?? [buildParsed(101)])),
      verify: jest.fn(),
    }

    const handler = new MailImapSyncHandler(
      mailboxRepo as unknown as Repository<MailMailboxEntity>,
      cursorRepo as unknown as Repository<MailFolderCursorEntity>,
      mailboxService as unknown as MailMailboxService,
      inboundService as unknown as MailInboundService,
      imapClient as unknown as MailImapClient,
    )

    return { handler, cursorRepo, cursorSaveSpy, cursor: existingCursor, imapClient, inboundService, mailboxService }
  }

  it('UIDVALIDITY 一致时应自 lastUid+1 拉取并在落库成功后推进游标', async () => {
    const { handler, cursorSaveSpy, imapClient } = buildHandler()

    const outcome = await handler.handle(buildTask('mb-1'))

    expect(outcome.outcome).toBe('succeeded')
    expect(imapClient.fetchSince).toHaveBeenCalledWith(expect.objectContaining({
      folder: 'INBOX',
      lastUid: 100,
    }))
    expect(cursorSaveSpy).toHaveBeenCalled()
    const savedCursor = (cursorSaveSpy.mock.calls.at(-1)?.[0] ?? {}) as MailFolderCursorEntity
    expect(savedCursor.lastUid).toBe('101')
    expect(savedCursor.lastPolledAt).toBeInstanceOf(Date)
  })

  it('UIDVALIDITY 变更应重置游标从 0 重拉（靠指纹幂等去重兜底）', async () => {
    const { handler, imapClient } = buildHandler({ serverUidValidity: 2000n })

    const outcome = await handler.handle(buildTask('mb-1'))

    expect(outcome.outcome).toBe('succeeded')
    expect(imapClient.fetchSince).toHaveBeenCalledWith(expect.objectContaining({
      folder: 'INBOX',
      lastUid: 0,
    }))
  })

  it('凭据隔离中的邮箱自动任务应跳过（手动触发不受限）', async () => {
    const { handler, imapClient } = buildHandler({ healthStatus: MAIL_HEALTH_STATUS.CREDENTIAL_ERROR })

    const autoOutcome = await handler.handle(buildTask('mb-1', false))
    expect(autoOutcome.outcome === 'succeeded' ? (autoOutcome.result?.skipped ?? false) : false).toBe(true)
    expect(imapClient.getUidValidity).not.toHaveBeenCalled()

    const manualOutcome = await handler.handle(buildTask('mb-1', true))
    expect(manualOutcome.outcome).toBe('succeeded')
  })

  it('停用邮箱的任务应直接跳过', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(null)
    const handler = new MailImapSyncHandler(
      mailboxRepo as unknown as Repository<MailMailboxEntity>,
      createRepoMock<MailFolderCursorEntity>() as unknown as Repository<MailFolderCursorEntity>,
      {} as MailMailboxService,
      {} as MailInboundService,
      {} as MailImapClient,
    )

    const outcome = await handler.handle(buildTask('mb-1'))
    expect(outcome.outcome === 'succeeded' ? (outcome.result?.skipped ?? false) : false).toBe(true)
  })

  it('全部文件夹落库成功后应回写同步成功状态', async () => {
    const { handler, mailboxService } = buildHandler()

    await handler.handle(buildTask('mb-1'))

    expect(mailboxService.recordSyncSuccess).toHaveBeenCalledWith('mb-1')
  })
})
