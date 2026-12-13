/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件传输客户端抽象与默认实现：IMAP（imapflow）、SMTP（nodemailer）、ESP（通用 REST），外部边界单测一律 mock
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ImapFlow } from 'imapflow'
import type { MailboxLockObject } from 'imapflow'
import { simpleParser } from 'mailparser'
import type { AddressObject, ParsedMail } from 'mailparser'
import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'

import { extractPureAddress, normalizeEmailAddress } from '../mail.utils'

/** IMAP 客户端注入 token */
export const MAIL_IMAP_CLIENT = Symbol('MAIL_IMAP_CLIENT')
/** SMTP 客户端注入 token */
export const MAIL_SMTP_CLIENT = Symbol('MAIL_SMTP_CLIENT')
/** ESP 投递客户端注入 token */
export const MAIL_ESP_CLIENT = Symbol('MAIL_ESP_CLIENT')

/** 传输连接参数（凭据为解密后的明文，仅在内存瞬时使用） */
export interface MailTransportConfig {
  host: string
  port: number
  tls: boolean
  username: string
  passwordPlain: string
}

export interface ImapVerifyResult {
  ok: boolean
  message: string
}

export interface ParsedImapAttachment {
  fileName: string
  mimeType: string | null
  content: Buffer
  size: number
}

export interface ParsedImapMessage {
  uid: number
  rfcMessageId: string | null
  inReplyTo: string | null
  referencesIds: string[]
  fromAddress: string
  toAddresses: string[]
  ccAddresses: string[]
  subject: string
  bodyText: string | null
  bodyHtml: string | null
  /** RFC 5322 头（键统一小写，供防环路分类） */
  headers: Record<string, string>
  /** 邮件 Date 头或服务器 internalDate（缺省时为当前时刻） */
  sentOrReceivedAt: Date
  /** 解析出的附件列表 */
  attachments: ParsedImapAttachment[]
}

export interface ImapFetchInput extends MailTransportConfig {
  folder: string
  /** 起始 UID（拉取 lastUid + 1 之后的新邮件） */
  lastUid: number
  /** 内部日期下限（首次接入或游标重置时限定回溯窗口，防止一次加载全量历史） */
  sinceDate?: Date
}

/** IMAP 客户端接口：连通性验证与增量拉取 */
export interface MailImapClient {
  /** 验证 IMAP 登录连通性 */
  verify(config: MailTransportConfig): Promise<ImapVerifyResult>
  /** 读取文件夹 UIDVALIDITY（bigint 原值） */
  getUidValidity(config: MailTransportConfig, folder: string): Promise<bigint | null>
  /** 拉取 lastUid 之后的新邮件并解析 */
  fetchSince(input: ImapFetchInput): Promise<ParsedImapMessage[]>
}

/** SMTP 验证结果 */
export type SmtpVerifyResult = ImapVerifyResult

export interface SmtpSendInput extends MailTransportConfig {
  fromEmail: string
  fromName: string
  toAddresses: string[]
  ccAddresses: string[]
  replyToEmail: string
  /** 回信链路指向的 Message-ID */
  inReplyTo: string | null
  /** 完整 References 链路 */
  referencesIds: string[]
  subject: string
  bodyHtml: string
  bodyText: string | null
  /** 出站附件（报价 PDF 等，可选） */
  attachments?: SmtpSendAttachment[]
}

/** 出站邮件附件（发送时由处理器从私有存储读取后传入） */
export interface SmtpSendAttachment {
  fileName: string
  content: Buffer
  contentType?: string | null
}

/** SMTP 客户端接口：连通性验证与品牌发信 */
export interface MailSmtpClient {
  /** 验证 SMTP 认证连通性 */
  verify(config: MailTransportConfig): Promise<SmtpVerifyResult>
  /** 发送邮件：服务端 250 OK 返回 messageId；明确拒绝抛普通错误；结果未知抛 SmtpUnknownDeliveryError */
  send(input: SmtpSendInput): Promise<{ messageId: string }>
}

/** SMTP 外部投递结果未知异常：超时 / 断连时抛出，Worker 冻结为 UNKNOWN 禁止自动重发 */
export class SmtpUnknownDeliveryError extends Error {
  override name = 'SmtpUnknownDeliveryError'
  constructor(message: string) {
    super(message)
  }
}

/** SMTP 失败分类：unknown（外部结果未知，禁止重发）或 failed（明确拒绝，允许退避重试进 DEAD） */
export function classifySmtpFailure(err: unknown): 'unknown' | 'failed' {
  if (err instanceof SmtpUnknownDeliveryError)
    return 'unknown'

  const code = err instanceof Error
    ? (typeof (err as { code?: unknown }).code === 'string' ? (err as unknown as { code: string }).code : '')
    : ''
  // 连接中断 / 超时 / 套接字异常：DATA 中途失败无法确认外部是否已投递
  const unknownCodes = new Set(['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'ECONNABORTED', 'UND_ERR_SOCKET'])
  if (unknownCodes.has(code))
    return 'unknown'

  const message = err instanceof Error ? err.message : String(err)
  if (/timeout|socket.*(close|hang)|connection.*(closed|dropped|reset)/i.test(message))
    return 'unknown'

  return 'failed'
}

export interface EspSendInput {
  providerCode: string
  apiKeyPlain: string
  sendingDomain: string
  fromEmail: string
  replyToEmail: string
  toEmail: string
  subject: string
  bodyHtml: string
  /** ESP 侧幂等去重标识 */
  customId: string
}

export interface EspSendResult {
  espMessageId: string | null
}

/** ESP 投递客户端接口：通用 REST 网关约定，真实提供商按 provider_code 适配 */
export interface MailEspClient {
  send(input: EspSendInput): Promise<EspSendResult>
}

interface MailAddressItem {
  address?: string | null
}

/** 将地址组解析为规范化地址数组 */
function envelopeAddresses(group: MailAddressItem[] | undefined): string[] {
  if (!group)
    return []
  return group
    .map(item => extractPureAddress(item.address))
    .filter(addr => addr.length > 0)
}

/** 归一化 mailparser 地址头（单 AddressObject 或多值数组）为地址项数组 */
function toAddressItems(field: AddressObject | AddressObject[] | undefined): MailAddressItem[] {
  if (!field)
    return []
  const objects = Array.isArray(field) ? field : [field]
  return objects.flatMap(obj => obj.value ?? [])
}

/** 从 ParsedMail 提取 RFC 5322 头（键统一小写） */
function extractLowerCaseHeaders(parsed: ParsedMail): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [key, value] of parsed.headers ?? []) {
    const normalizedKey = key.toLowerCase()
    if (typeof value === 'string') {
      headers[normalizedKey] = value
    }
    else if (value !== null && value !== undefined && typeof value === 'object') {
      const text = (value as { text?: unknown }).text
      if (typeof text === 'string')
        headers[normalizedKey] = text
    }
  }
  return headers
}

/** 从 ParsedMail 提取附件列表 */
function extractAttachments(parsed: ParsedMail): ParsedImapAttachment[] {
  const result: ParsedImapAttachment[] = []
  for (const attachment of parsed.attachments ?? []) {
    const fileName = attachment.filename?.trim() ?? 'unnamed-attachment'
    const content = Buffer.isBuffer(attachment.content) ? attachment.content : Buffer.alloc(0)
    result.push({
      fileName: fileName.slice(0, 200),
      mimeType: attachment.contentType ?? null,
      content,
      size: content.length,
    })
  }
  return result
}

/** 解析 RFC 822 原始报文为结构化消息 */
export async function parseRawMailSource(source: Buffer): Promise<ParsedImapMessage> {
  const parsed = await simpleParser(source)
  const headers = extractLowerCaseHeaders(parsed)

  const referencesRaw = headers.references ?? ''
  const referencesIds = referencesRaw
    .split(/\s+/)
    .map(item => item.trim())
    .filter(item => item.length > 0)

  const dateValue = parsed.date
  const htmlValue = typeof parsed.html === 'string' ? parsed.html : null

  const sentAt = dateValue && !Number.isNaN(dateValue.getTime()) ? dateValue : new Date()

  return {
    uid: 0,
    rfcMessageId: parsed.messageId?.trim() ?? null,
    inReplyTo: parsed.inReplyTo?.trim() ?? null,
    referencesIds,
    fromAddress: extractPureAddress(parsed.from?.value?.[0]?.address),
    toAddresses: envelopeAddresses(toAddressItems(parsed.to)),
    ccAddresses: envelopeAddresses(toAddressItems(parsed.cc)),
    subject: (parsed.subject ?? '').slice(0, 500),
    bodyText: typeof parsed.text === 'string' ? parsed.text : null,
    bodyHtml: htmlValue,
    headers,
    sentOrReceivedAt: sentAt,
    attachments: extractAttachments(parsed),
  }
}

/** 基于 imapflow 的 IMAP 客户端默认实现 */
@Injectable()
export class ImapFlowMailClient implements MailImapClient {
  private readonly logger = new Logger(ImapFlowMailClient.name)

  buildConnection(config: MailTransportConfig): ImapFlow {
    return new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.tls,
      auth: { user: config.username, pass: config.passwordPlain },
      logger: false,
    })
  }

  async verify(config: MailTransportConfig): Promise<ImapVerifyResult> {
    const client = this.buildConnection(config)
    try {
      await client.connect()
      return { ok: true, message: 'IMAP 登录成功' }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`IMAP 连通性验证失败 [host=${config.host}:${config.port}]：${message}`)
      return { ok: false, message: `IMAP 登录失败：${message}` }
    }
    finally {
      await client.logout().catch(() => undefined)
    }
  }

  async getUidValidity(config: MailTransportConfig, folder: string): Promise<bigint | null> {
    const client = this.buildConnection(config)
    let lock: MailboxLockObject | null = null
    try {
      await client.connect()
      lock = await client.getMailboxLock(folder)
      const mailbox = client.mailbox
      if (!mailbox || typeof mailbox === 'boolean')
        return null
      return mailbox.uidValidity
    }
    finally {
      lock?.release()
      await client.logout().catch(() => undefined)
    }
  }

  async fetchSince(input: ImapFetchInput): Promise<ParsedImapMessage[]> {
    const client = this.buildConnection(input)
    let lock: MailboxLockObject | null = null
    const messages: ParsedImapMessage[] = []

    try {
      await client.connect()
      lock = await client.getMailboxLock(input.folder)
      // UID 序列 n:* 语义包含服务端当前最高 UID（可能小于 n），逐封按 uid > lastUid 二次过滤；
      // 指定 sinceDate 时叠加内部日期下限（首次接入回溯窗口），双重收敛拉取范围
      const range = `${input.lastUid + 1}:*`
      const criteria: Record<string, unknown> = { uid: range }
      if (input.sinceDate)
        criteria.since = input.sinceDate
      for await (const msg of client.fetch(
        criteria,
        { uid: true, envelope: true, source: true, internalDate: true },
      )) {
        if (msg.uid <= input.lastUid || !msg.source)
          continue
        const parsed = await parseRawMailSource(msg.source)
        parsed.uid = msg.uid
        if (msg.internalDate) {
          const internalDate = msg.internalDate instanceof Date
            ? msg.internalDate
            : new Date(msg.internalDate)
          if (!Number.isNaN(internalDate.getTime()))
            parsed.sentOrReceivedAt = internalDate
        }
        messages.push(parsed)
      }
    }
    finally {
      lock?.release()
      await client.logout().catch(() => undefined)
    }

    messages.sort((a, b) => a.uid - b.uid)
    return messages
  }
}

/** 基于 nodemailer 的 SMTP 客户端默认实现 */
@Injectable()
export class NodemailerSmtpClient implements MailSmtpClient {
  private readonly logger = new Logger(NodemailerSmtpClient.name)

  buildTransport(config: MailTransportConfig): Transporter {
    return nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.tls,
      auth: { user: config.username, pass: config.passwordPlain },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    })
  }

  async verify(config: MailTransportConfig): Promise<SmtpVerifyResult> {
    const transporter = this.buildTransport(config)
    try {
      await transporter.verify()
      return { ok: true, message: 'SMTP 认证成功' }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`SMTP 连通性验证失败 [host=${config.host}:${config.port}]：${message}`)
      return { ok: false, message: `SMTP 认证失败：${message}` }
    }
  }

  async send(input: SmtpSendInput): Promise<{ messageId: string }> {
    const transporter = this.buildTransport(input)
    try {
      const references = input.referencesIds.length > 0
        ? input.referencesIds.join(' ')
        : undefined
      const info = await transporter.sendMail({
        from: { name: input.fromName, address: input.fromEmail },
        to: input.toAddresses,
        cc: input.ccAddresses.length > 0 ? input.ccAddresses : undefined,
        replyTo: input.replyToEmail,
        inReplyTo: input.inReplyTo ?? undefined,
        references,
        attachments: input.attachments?.length
          ? input.attachments.map(att => ({
              filename: att.fileName,
              content: att.content,
              contentType: att.contentType ?? undefined,
            }))
          : undefined,
        subject: input.subject,
        html: input.bodyHtml,
        text: input.bodyText ?? undefined,
      })
      return { messageId: info.messageId ?? '' }
    }
    catch (err: unknown) {
      if (classifySmtpFailure(err) === 'unknown') {
        const message = err instanceof Error ? err.message : String(err)
        throw new SmtpUnknownDeliveryError(`SMTP 发送中途连接中断或超时，外部投递结果未知：${message}`)
      }
      throw err
    }
  }
}

/** 通用 REST 网关 ESP 客户端默认实现（POST {base}/v1/messages，Bearer 认证） */
@Injectable()
export class HttpEspClient implements MailEspClient {
  private readonly logger = new Logger(HttpEspClient.name)
  /** ESP 网关基础地址（经环境变量配置；真实 ESP 提供商按 provider_code 适配各自 API） */
  private readonly apiBaseUrl: string
  private readonly requestTimeoutMs = 20_000

  constructor(configService: ConfigService) {
    this.apiBaseUrl = (configService.get<string>('mail.espApiBaseUrl') ?? '').trim().replace(/\/+$/, '')
  }

  async send(input: EspSendInput): Promise<EspSendResult> {
    if (!this.apiBaseUrl) {
      throw new Error(
        `ESP 通道（${input.providerCode}）尚未配置投递网关（MAIL_ESP_API_BASE_URL），拒绝投递`,
      )
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs)
    try {
      const response = await fetch(`${this.apiBaseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.apiKeyPlain}`,
        },
        body: JSON.stringify({
          provider: input.providerCode,
          from: `${input.sendingDomain}:${input.fromEmail}`,
          reply_to: normalizeEmailAddress(input.replyToEmail),
          to: [normalizeEmailAddress(input.toEmail)],
          subject: input.subject,
          html: input.bodyHtml,
          custom_id: input.customId,
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new Error(`ESP API HTTP ${response.status}：${text.slice(0, 200)}`)
      }

      const data = (await response.json().catch(() => ({}))) as { message_id?: string, id?: string }
      return { espMessageId: data.message_id ?? data.id ?? null }
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError')
        throw new Error(`ESP API 请求超时（>${this.requestTimeoutMs}ms）`)
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }
}
