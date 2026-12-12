/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 物理邮箱服务：凭据加密回环、唯一性校验、健康状态联动、连通性测试与手动增量同步入队
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { OutboxService } from '../../../worker/outbox.service'
import { MailFolderCursorEntity } from '../entities/mail-folder-cursor.entity'
import { MailMailboxEntity } from '../entities/mail-mailbox.entity'
import { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailErrorCode } from '../error-codes'
import {
  MAIL_HEALTH_STATUS,
  MAIL_IMAP_INBOX_FOLDER,
  MAIL_IMAP_SENT_FOLDER,
  MAIL_OUTBOX_TASKS,
} from '../mail.constants'
import { normalizeEmailAddress } from '../mail.utils'
import {
  MAIL_IMAP_CLIENT,
  MAIL_SMTP_CLIENT,
  type MailImapClient,
  type MailSmtpClient,
  type MailTransportConfig,
} from '../transport/mail-clients'
import type {
  MailMailboxTestResultVo,
  MailMailboxVo,
  MailboxListDto,
  MailboxSaveDto,
  MailboxUpdateDto,
} from './dto/mailbox.dto'

@Injectable()
export class MailMailboxService {
  private readonly logger = new Logger(MailMailboxService.name)

  constructor(
    @InjectRepository(MailMailboxEntity)
    private readonly mailboxRepo: Repository<MailMailboxEntity>,
    @InjectRepository(MailFolderCursorEntity)
    private readonly cursorRepo: Repository<MailFolderCursorEntity>,
    @InjectRepository(MailSenderIdentityEntity)
    private readonly senderIdentityRepo: Repository<MailSenderIdentityEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    private readonly outboxService: OutboxService,
    @Inject(MAIL_IMAP_CLIENT)
    private readonly imapClient: MailImapClient,
    @Inject(MAIL_SMTP_CLIENT)
    private readonly smtpClient: MailSmtpClient,
  ) {}

  /** 邮箱列表（健康概览面板），按创建时间倒序 */
  async getList(dto: MailboxListDto): Promise<MailMailboxVo[]> {
    const qb = this.mailboxRepo.createQueryBuilder('mb').orderBy('mb.createTime', 'DESC')

    if (dto.healthStatus !== undefined)
      qb.andWhere('mb.healthStatus = :healthStatus', { healthStatus: dto.healthStatus })

    const keyword = dto.keyword?.trim()
    if (keyword)
      qb.andWhere('(mb.name ILIKE :kw OR mb.emailAddress ILIKE :kw)', { kw: `%${keyword}%` })

    const records = await qb.getMany()
    return records.map(record => this.toVo(record))
  }

  /** 创建物理邮箱：地址全局唯一、凭据 AES-256-GCM 加密入库 */
  async create(dto: MailboxSaveDto, operatorId: string): Promise<MailMailboxVo> {
    const emailAddress = normalizeEmailAddress(dto.emailAddress)
    await this.assertEmailAvailable(emailAddress)

    const entity = this.mailboxRepo.create({
      name: dto.name.trim(),
      emailAddress,
      imapHost: dto.imapHost.trim(),
      imapPort: dto.imapPort,
      imapTls: dto.imapTls,
      smtpHost: dto.smtpHost.trim(),
      smtpPort: dto.smtpPort,
      smtpTls: dto.smtpTls,
      username: dto.username.trim(),
      credentialsEncrypted: this.credentialsCryptoService.encrypt(dto.passwordOrToken ?? ''),
      syncSentEnabled: dto.syncSentEnabled,
      initialLookbackDays: dto.initialLookbackDays,
      isEnabled: dto.isEnabled,
      healthStatus: MAIL_HEALTH_STATUS.PENDING,
      creator: operatorId,
      updater: operatorId,
    })
    const saved = await this.mailboxRepo.save(entity)
    return this.toVo(saved)
  }

  /** 更新物理邮箱：凭据仅在显式传入时改写，接口永不回显 */
  async update(id: string, dto: MailboxUpdateDto, operatorId: string): Promise<void> {
    const mailbox = await this.getExistsMailbox(id)

    if (dto.emailAddress !== undefined) {
      const emailAddress = normalizeEmailAddress(dto.emailAddress)
      await this.assertEmailAvailable(emailAddress, mailbox.id)
      mailbox.emailAddress = emailAddress
    }
    if (dto.name !== undefined)
      mailbox.name = dto.name.trim()
    if (dto.imapHost !== undefined)
      mailbox.imapHost = dto.imapHost.trim()
    if (dto.imapPort !== undefined)
      mailbox.imapPort = dto.imapPort
    if (dto.imapTls !== undefined)
      mailbox.imapTls = dto.imapTls
    if (dto.smtpHost !== undefined)
      mailbox.smtpHost = dto.smtpHost.trim()
    if (dto.smtpPort !== undefined)
      mailbox.smtpPort = dto.smtpPort
    if (dto.smtpTls !== undefined)
      mailbox.smtpTls = dto.smtpTls
    if (dto.username !== undefined)
      mailbox.username = dto.username.trim()
    if (dto.passwordOrToken !== undefined && dto.passwordOrToken.length > 0)
      mailbox.credentialsEncrypted = this.credentialsCryptoService.encrypt(dto.passwordOrToken)
    if (dto.syncSentEnabled !== undefined)
      mailbox.syncSentEnabled = dto.syncSentEnabled
    if (dto.initialLookbackDays !== undefined)
      mailbox.initialLookbackDays = dto.initialLookbackDays
    if (dto.isEnabled !== undefined)
      mailbox.isEnabled = dto.isEnabled

    // 连接参数或凭据变化后重置健康状态待重检
    if (dto.passwordOrToken !== undefined || dto.imapHost !== undefined || dto.smtpHost !== undefined)
      mailbox.healthStatus = MAIL_HEALTH_STATUS.PENDING

    mailbox.updater = operatorId
    await this.mailboxRepo.save(mailbox)
  }

  /**
   * 连通性测试（设计文档 §3.1）：同时验证 IMAP 登录与 SMTP 认证，
   * 并按结果联动健康状态（双通→正常；认证失败→凭据错；超时限额→限额或超时）。
   */
  async testConnection(id: string): Promise<MailMailboxTestResultVo> {
    const mailbox = await this.getExistsMailbox(id)
    const config = this.buildTransportConfig(mailbox)

    const imapResult = await this.imapClient.verify(config)
    const smtpResult = await this.smtpClient.verify(config)

    const bothOk = imapResult.ok && smtpResult.ok
    const anyCredentialIssue = this.isCredentialIssue(imapResult.message) || this.isCredentialIssue(smtpResult.message)

    mailbox.healthStatus = bothOk
      ? MAIL_HEALTH_STATUS.HEALTHY
      : anyCredentialIssue
        ? MAIL_HEALTH_STATUS.CREDENTIAL_ERROR
        : MAIL_HEALTH_STATUS.RATE_OR_TIMEOUT
    mailbox.lastError = bothOk
      ? null
      : [imapResult.ok ? null : imapResult.message, smtpResult.ok ? null : smtpResult.message]
          .filter(Boolean)
          .join('；')
    await this.mailboxRepo.save(mailbox)

    return {
      imapOk: imapResult.ok,
      smtpOk: smtpResult.ok,
      imapMessage: imapResult.message,
      smtpMessage: smtpResult.message,
    }
  }

  /** 手动触发增量同步：入队 mail.imap.sync（分钟桶幂等键防重复排队） */
  async syncNow(id: string, operatorId: string): Promise<void> {
    const mailbox = await this.getExistsMailbox(id)
    if (!mailbox.isEnabled)
      throw businessError('物理邮箱已停用，无法触发同步', {
        code: MailErrorCode.MAILBOX_NOT_EXISTS,
      })

    // 手动触发允许重试被凭据隔离的邮箱：先回到待检状态
    if (mailbox.healthStatus === MAIL_HEALTH_STATUS.CREDENTIAL_ERROR) {
      mailbox.healthStatus = MAIL_HEALTH_STATUS.PENDING
      await this.mailboxRepo.save(mailbox)
    }

    const bucket = new Date().toISOString().slice(0, 16)
    const { deduplicated } = await this.outboxService.enqueue({
      taskType: MAIL_OUTBOX_TASKS.IMAP_SYNC,
      idempotencyKey: `mail:imap:${mailbox.id}:${bucket}`,
      connectionKey: `mailbox:${mailbox.id}`,
      isOutbound: false,
      payload: { mailboxId: mailbox.id, folders: this.resolveSyncFolders(mailbox), manual: true },
    })

    this.logger.log(
      `手动触发邮箱增量同步 [mailboxId=${mailbox.id}, operator=${operatorId}${deduplicated ? '，任务已在队列中跳过重复入队' : ''}]`,
    )
  }

  /** 读取邮箱实体（不存在即抛错） */
  async getExistsMailbox(id: string): Promise<MailMailboxEntity> {
    const mailbox = await this.mailboxRepo.findOne({ where: { id } })
    if (!mailbox)
      throw businessError(MailErrorCode.MAILBOX_NOT_EXISTS.message, {
        code: MailErrorCode.MAILBOX_NOT_EXISTS,
      })
    return mailbox
  }

  /** 解密凭据构建传输配置（密文缺失即抛凭据错） */
  buildTransportConfig(mailbox: MailMailboxEntity): MailTransportConfig {
    let passwordPlain: string
    try {
      passwordPlain = this.credentialsCryptoService.decrypt(mailbox.credentialsEncrypted)
    }
    catch {
      throw businessError('邮箱凭据密文解析失败，请重新保存登录密码或令牌', {
        code: MailErrorCode.MAILBOX_NOT_EXISTS,
      })
    }
    return {
      host: mailbox.imapHost,
      port: mailbox.imapPort,
      tls: mailbox.imapTls,
      username: mailbox.username,
      passwordPlain,
    }
  }

  /** 构建各文件夹的 SMTP 传输配置（共享 IMAP 账号密码） */
  buildSmtpConfig(mailbox: MailMailboxEntity): MailTransportConfig {
    const imapConfig = this.buildTransportConfig(mailbox)
    return { ...imapConfig, host: mailbox.smtpHost, port: mailbox.smtpPort, tls: mailbox.smtpTls }
  }

  /** 解析同步文件夹清单（INBOX 恒同步，Sent 视开关） */
  resolveSyncFolders(mailbox: MailMailboxEntity): string[] {
    const folders = [MAIL_IMAP_INBOX_FOLDER]
    if (mailbox.syncSentEnabled)
      folders.push(MAIL_IMAP_SENT_FOLDER)
    return folders
  }

  /** 邮箱自身地址与全部可信发信身份地址（自发回流识别依据） */
  async getSelfAddresses(mailboxId: string): Promise<string[]> {
    const mailbox = await this.mailboxRepo.findOne({ where: { id: mailboxId } })
    const identities = await this.senderIdentityRepo.find({ where: { mailboxId } })
    const addresses = new Set<string>()
    if (mailbox)
      addresses.add(normalizeEmailAddress(mailbox.emailAddress))
    for (const identity of identities) {
      addresses.add(normalizeEmailAddress(identity.fromEmail))
      addresses.add(normalizeEmailAddress(identity.replyToEmail))
    }
    return [...addresses]
  }

  /** 依据同步异常联动健康状态：凭据错立即隔离（不阻塞其他邮箱） */
  async recordSyncFailure(mailboxId: string, errorMessage: string, isCredentialError: boolean): Promise<void> {
    const mailbox = await this.mailboxRepo.findOne({ where: { id: mailboxId } })
    if (!mailbox)
      return
    mailbox.consecutiveErrors += 1
    mailbox.lastError = errorMessage.slice(0, 1000)
    mailbox.healthStatus = isCredentialError
      ? MAIL_HEALTH_STATUS.CREDENTIAL_ERROR
      : MAIL_HEALTH_STATUS.RATE_OR_TIMEOUT
    await this.mailboxRepo.save(mailbox)
  }

  /** 依据同步成功重置健康面板 */
  async recordSyncSuccess(mailboxId: string): Promise<void> {
    const mailbox = await this.mailboxRepo.findOne({ where: { id: mailboxId } })
    if (!mailbox)
      return
    mailbox.consecutiveErrors = 0
    mailbox.healthStatus = MAIL_HEALTH_STATUS.HEALTHY
    mailbox.lastError = null
    mailbox.lastSyncedAt = new Date()
    await this.mailboxRepo.save(mailbox)
  }

  /** SMTP 认证失败联动发信身份验证状态（凭据错时品牌身份不可信） */
  async markSenderIdentitiesUnverified(mailboxId: string): Promise<void> {
    await this.senderIdentityRepo.update(
      { mailboxId, isVerified: true },
      { isVerified: false },
    )
  }

  private isCredentialIssue(message: string): boolean {
    return /(auth|login|credential|密码|认证|凭据|invalid.*user|535|530)/i.test(message)
  }

  private async assertEmailAvailable(emailAddress: string, excludeId?: string): Promise<void> {
    const where = excludeId ? { emailAddress, id: Not(excludeId) } : { emailAddress }
    const existing = await this.mailboxRepo.findOne({ where })
    if (existing) {
      throw businessError(MailErrorCode.MAILBOX_EMAIL_DUPLICATE.message, {
        code: MailErrorCode.MAILBOX_EMAIL_DUPLICATE,
      })
    }
  }

  private toVo(entity: MailMailboxEntity): MailMailboxVo {
    return {
      id: entity.id,
      name: entity.name,
      emailAddress: entity.emailAddress,
      imapHost: entity.imapHost,
      imapPort: entity.imapPort,
      imapTls: entity.imapTls,
      smtpHost: entity.smtpHost,
      smtpPort: entity.smtpPort,
      smtpTls: entity.smtpTls,
      username: entity.username,
      hasCredentials: Boolean(entity.credentialsEncrypted),
      syncSentEnabled: entity.syncSentEnabled,
      initialLookbackDays: entity.initialLookbackDays,
      healthStatus: entity.healthStatus,
      consecutiveErrors: entity.consecutiveErrors,
      lastSyncedAt: entity.lastSyncedAt ? entity.lastSyncedAt.getTime() : null,
      lastError: entity.lastError,
      isEnabled: entity.isEnabled,
      createTime: entity.createTime.getTime(),
    }
  }
}
