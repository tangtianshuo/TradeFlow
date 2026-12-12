import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { MailMailboxService } from './mailbox.service'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxService } from '../../../worker/outbox.service'
import { MailFolderCursorEntity } from '../entities/mail-folder-cursor.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MAIL_HEALTH_STATUS, MAIL_IMAP_INBOX_FOLDER, MAIL_IMAP_SENT_FOLDER } from '../mail.constants'
import type { MailImapClient, MailSmtpClient } from '../transport/mail-clients'
import type { MailboxSaveDto } from './dto/mailbox.dto'

type RepoMock<T extends object> = ReturnType<typeof createRepoMock<T>>

/** 单测共享的真实加密实例（凭据回环测试使用真实密文而非占位字符串） */
const testCrypto = new CredentialsCryptoService({ get: () => '' } as never)

function createRepoMock<T extends object>() {
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    create: jest.fn((entity: Partial<T>): T => ({ ...entity, createTime: new Date(), updateTime: new Date() } as T)),
    update: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(),
  }
}

function buildService(overrides?: {
  mailboxRepo?: RepoMock<MailMailboxEntity>
  imapClient?: MailImapClient
  smtpClient?: MailSmtpClient
  outboxService?: { enqueue: jest.Mock }
}) {
  const credentialsCryptoService = new CredentialsCryptoService({ get: () => '' } as never)
  const mailboxRepo = overrides?.mailboxRepo ?? createRepoMock<MailMailboxEntity>()
  const imapClient = overrides?.imapClient ?? {
    verify: jest.fn<MailImapClient['verify']>().mockResolvedValue({ ok: true, message: 'IMAP 登录成功' }),
    getUidValidity: jest.fn<MailImapClient['getUidValidity']>().mockResolvedValue(1000n),
    fetchSince: jest.fn<MailImapClient['fetchSince']>().mockResolvedValue([]),
  }
  const smtpClient = overrides?.smtpClient ?? {
    verify: jest.fn<MailSmtpClient['verify']>().mockResolvedValue({ ok: true, message: 'SMTP 认证成功' }),
    send: jest.fn<MailSmtpClient['send']>().mockResolvedValue({ messageId: 'mid' }),
  }
  const outboxService = overrides?.outboxService ?? {
    enqueue: jest.fn(() => Promise.resolve({ task: { id: 'task-1' }, deduplicated: false })),
  }

  const service = new MailMailboxService(
    mailboxRepo as unknown as Repository<MailMailboxEntity>,
    createRepoMock<MailFolderCursorEntity>() as unknown as Repository<MailFolderCursorEntity>,
    createRepoMock() as unknown as Repository<MailSenderIdentityEntity>,
    credentialsCryptoService,
    outboxService as unknown as OutboxService,
    imapClient,
    smtpClient,
  )
  return { service, mailboxRepo, imapClient, smtpClient, outboxService, credentialsCryptoService }
}

function buildSaveDto(overrides?: Partial<MailboxSaveDto>): MailboxSaveDto {
  return {
    name: '品牌 A 主邮箱',
    emailAddress: 'Sales@Brand-A.com',
    imapHost: 'imap.brand-a.com',
    imapPort: 993,
    imapTls: true,
    smtpHost: 'smtp.brand-a.com',
    smtpPort: 465,
    smtpTls: true,
    username: 'sales@brand-a.com',
    passwordOrToken: 'plain-secret',
    syncSentEnabled: true,
    initialLookbackDays: 7,
    isEnabled: true,
    ...overrides,
  }
}

describe('物理邮箱服务', () => {
  it('创建时应将邮箱地址规范化小写并加密凭据（密文不等于明文）', async () => {
    const { service, mailboxRepo, credentialsCryptoService } = buildService()
    const saveSpy = jest.spyOn(mailboxRepo, 'save')
    const encryptSpy = jest.spyOn(credentialsCryptoService, 'encrypt')

    const vo = await service.create(buildSaveDto(), 'operator-1')

    expect(encryptSpy).toHaveBeenCalledWith('plain-secret')
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.emailAddress).toBe('sales@brand-a.com')
    expect(saved.credentialsEncrypted).not.toContain('plain-secret')
    expect(vo.hasCredentials).toBe(true)
  })

  it('凭据加密回环：入库密文解密后应还原明文', () => {
    const { service, credentialsCryptoService } = buildService()
    const dto = buildSaveDto({ passwordOrToken: 'oauth-token-abc' })
    const encrypted = credentialsCryptoService.encrypt(dto.passwordOrToken ?? '')

    expect(credentialsCryptoService.decrypt(encrypted)).toBe('oauth-token-abc')

    const config = service.buildTransportConfig({
      imapHost: 'imap.brand-a.com',
      imapPort: 993,
      imapTls: true,
      smtpHost: 'smtp.brand-a.com',
      smtpPort: 465,
      smtpTls: true,
      username: 'sales@brand-a.com',
      credentialsEncrypted: encrypted,
    } as MailMailboxEntity)
    expect(config.passwordPlain).toBe('oauth-token-abc')
    void service
  })

  it('地址重复时应拒绝创建', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'existing' })
    const { service } = buildService({ mailboxRepo })

    await expect(service.create(buildSaveDto(), 'operator-1')).rejects.toThrow('该邮箱账号已接入')
  })

  it('更新时未提供凭据则保持原密文不变', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', emailAddress: 'sales@brand-a.com', credentialsEncrypted: 'v1:keep', healthStatus: MAIL_HEALTH_STATUS.HEALTHY }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')
    const { service } = buildService({ mailboxRepo })

    await service.update('mb-1', { name: '新名字' }, 'operator-2')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.name).toBe('新名字')
    expect(saved.credentialsEncrypted).toBe('v1:keep')
    expect(saved.updater).toBe('operator-2')
  })

  it('更新凭据后应重置健康状态为待检', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', emailAddress: 'sales@brand-a.com', credentialsEncrypted: 'v1:old', healthStatus: MAIL_HEALTH_STATUS.HEALTHY }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')
    const { service } = buildService({ mailboxRepo })

    await service.update('mb-1', { passwordOrToken: 'new-secret' }, 'operator-2')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.credentialsEncrypted).not.toBe('v1:old')
    expect(saved.healthStatus).toBe(MAIL_HEALTH_STATUS.PENDING)
  })

  it('连通性测试双通应置健康，任一凭据错应置凭据异常', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', credentialsEncrypted: testCrypto.encrypt('real-pass'), healthStatus: MAIL_HEALTH_STATUS.PENDING }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')

    const imapClient = { verify: jest.fn<MailImapClient['verify']>().mockResolvedValue({ ok: true, message: `IMAP 登录成功` }), getUidValidity: jest.fn<MailImapClient['getUidValidity']>().mockResolvedValue(1000n), fetchSince: jest.fn<MailImapClient['fetchSince']>().mockResolvedValue([]) } as unknown as MailImapClient
    const smtpClient = { verify: jest.fn<MailSmtpClient['verify']>().mockResolvedValue({ ok: false, message: `SMTP 认证失败：535 凭据错误` }), send: jest.fn<MailSmtpClient['send']>().mockResolvedValue({ messageId: 'mid' }) } as unknown as MailSmtpClient
    const { service } = buildService({ mailboxRepo, imapClient, smtpClient })

    const result = await service.testConnection('mb-1')

    expect(result.imapOk).toBe(true)
    expect(result.smtpOk).toBe(false)
    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.healthStatus).toBe(MAIL_HEALTH_STATUS.CREDENTIAL_ERROR)
    expect(saved.lastError).toContain('SMTP')
  })

  it('连通性测试超时类失败应置限额或超时', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', credentialsEncrypted: testCrypto.encrypt('real-pass'), healthStatus: MAIL_HEALTH_STATUS.PENDING }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')

    const imapClient = { verify: jest.fn<MailImapClient['verify']>().mockResolvedValue({ ok: false, message: `连接超时 ETIMEDOUT` }), getUidValidity: jest.fn<MailImapClient['getUidValidity']>().mockResolvedValue(1000n), fetchSince: jest.fn<MailImapClient['fetchSince']>().mockResolvedValue([]) } as unknown as MailImapClient
    const smtpClient = { verify: jest.fn<MailSmtpClient['verify']>().mockResolvedValue({ ok: false, message: `连接超时` }), send: jest.fn<MailSmtpClient['send']>().mockResolvedValue({ messageId: 'mid' }) } as unknown as MailSmtpClient
    const { service } = buildService({ mailboxRepo, imapClient, smtpClient })

    await service.testConnection('mb-1')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.healthStatus).toBe(MAIL_HEALTH_STATUS.RATE_OR_TIMEOUT)
  })

  it('手动同步应入队 mail.imap.sync 且连接键为 mailbox:{id}', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', emailAddress: 'sales@brand-a.com', isEnabled: true, syncSentEnabled: false }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const outboxService = {
      enqueue: jest.fn(() => Promise.resolve({ task: { id: `task-9` }, deduplicated: false })),
    }
    const { service } = buildService({ mailboxRepo, outboxService })

    await service.syncNow('mb-1', 'operator-1')

    const enqueueCalls = (outboxService.enqueue as unknown as { mock: { calls: [Record<string, unknown>][] } }).mock.calls
    const enqueueInput = enqueueCalls[0]?.[0]
    expect(enqueueInput?.taskType).toBe('mail.imap.sync')
    expect(enqueueInput?.idempotencyKey).toContain('mail:imap:mb-1:')
    expect(enqueueInput?.connectionKey).toBe('mailbox:mb-1')
    expect(enqueueInput?.isOutbound).toBe(false)
  })

  it('停用邮箱不允许触发手动同步', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue({ id: 'mb-1', isEnabled: false })
    const { service } = buildService({ mailboxRepo })

    await expect(service.syncNow('mb-1', 'operator-1')).rejects.toThrow()
  })

  it('同步文件夹清单应受 syncSentEnabled 开关控制', () => {
    const { service } = buildService()
    expect(service.resolveSyncFolders({ syncSentEnabled: true } as MailMailboxEntity))
      .toEqual([MAIL_IMAP_INBOX_FOLDER, MAIL_IMAP_SENT_FOLDER])
    expect(service.resolveSyncFolders({ syncSentEnabled: false } as MailMailboxEntity))
      .toEqual([MAIL_IMAP_INBOX_FOLDER])
  })

  it('凭据密文损坏时构建传输配置应抛业务错误且不泄漏明文', () => {
    const { service } = buildService()
    expect(() => service.buildTransportConfig({
      imapHost: 'h',
      imapPort: 993,
      imapTls: true,
      smtpHost: 'h',
      smtpPort: 465,
      smtpTls: true,
      username: 'u',
      credentialsEncrypted: 'broken-cipher',
    } as MailMailboxEntity)).toThrow('凭据密文解析失败')
  })

  it('凭据同步失败应递增连续错误并置健康状态', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', consecutiveErrors: 0, healthStatus: MAIL_HEALTH_STATUS.HEALTHY }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')
    const { service } = buildService({ mailboxRepo })

    await service.recordSyncFailure('mb-1', '535 认证失败', true)

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.consecutiveErrors).toBe(1)
    expect(saved.healthStatus).toBe(MAIL_HEALTH_STATUS.CREDENTIAL_ERROR)
  })

  it('同步成功应清零连续错误并记录同步时刻', async () => {
    const mailboxRepo = createRepoMock<MailMailboxEntity>()
    const existing = { id: 'mb-1', consecutiveErrors: 3, healthStatus: MAIL_HEALTH_STATUS.RATE_OR_TIMEOUT, lastError: 'x' }
    ;(mailboxRepo.findOne as ReturnType<typeof jest.fn>).mockResolvedValue(existing)
    const saveSpy = jest.spyOn(mailboxRepo, 'save')
    const { service } = buildService({ mailboxRepo })

    await service.recordSyncSuccess('mb-1')

    const saved = saveSpy.mock.calls[0]?.[0]
    expect(saved.consecutiveErrors).toBe(0)
    expect(saved.healthStatus).toBe(MAIL_HEALTH_STATUS.HEALTHY)
    expect(saved.lastError).toBeNull()
    expect(saved.lastSyncedAt).toBeInstanceOf(Date)
  })
})
