/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 流通道服务：一次性 ticket 签发（规避 EventSource 无法自定义 header）与按用户订阅推送
 */
import { Injectable, Logger } from '@nestjs/common'
import type { Response } from 'express'
import { randomBytes } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import { DataSource } from 'typeorm'
import type { EntityManager } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { AI_STREAM_TICKET_TTL_MS } from '../ai.constants'
import { AiErrorCode } from '../error-codes'

/** 推送事件形态（载荷只含 id 与摘要，详情由前端按需拉取） */
export interface StreamEvent {
  type: 'message.created' | 'task.changed' | 'approval.pending' | 'task.progress'
  conversationId?: string
  taskId?: string
  status?: number
  stepCount?: number
  tool?: string
  summary: string
}

export async function notifyStream(manager: EntityManager, userId: string, event: StreamEvent) {
  await manager.query('SELECT pg_notify(\'ai_stream\', $1)', [JSON.stringify({ userId, event })])
}

interface TicketRecord {
  userId: string
  expiresAt: number
}

@Injectable()
export class AiStreamService {
  private readonly logger = new Logger(AiStreamService.name)
  private listener?: Promise<void>
  private release?: () => Promise<void>

  constructor(private readonly db: DataSource) {}

  /** 仅有浏览器订阅的 API 进程需要占用一条监听连接。断线后让浏览器重连并补查。 */
  ensureListening() {
    this.listener ??= this.listen().catch((error: unknown) => {
      this.listener = undefined
      throw error
    })
    return this.listener
  }

  private async listen() {
    const runner = this.db.createQueryRunner()
    const client = await runner.connect() as EventEmitter
    const receive = ({ channel, payload }: { channel: string, payload: string }) => {
      if (channel !== 'ai_stream')
        return
      try {
        const { userId, event } = JSON.parse(payload) as { userId: string, event: StreamEvent }
        this.publish(userId, event)
      }
      catch {
        this.logger.warn('忽略无法解析的 AI 通知')
      }
    }
    const disconnected = () => {
      if (!this.release)
        return
      void this.release().catch(() => this.logger.warn('AI 通知连接已断开'))
      for (const clients of this.subscribers.values())
        for (const res of clients) res.end()
    }
    this.release = async () => {
      this.release = undefined
      this.listener = undefined
      client.off('notification', receive)
      client.off('error', disconnected)
      client.off('end', disconnected)
      if (!runner.isReleased) {
        try {
          await runner.query('UNLISTEN ai_stream')
        }
        finally {
          await runner.release()
        }
      }
    }
    client.on('notification', receive)
    client.once('error', disconnected)
    client.once('end', disconnected)
    try {
      await runner.query('LISTEN ai_stream')
    }
    catch (err) {
      await this.release?.()
      throw err
    }
  }

  async onModuleDestroy() {
    await this.listener?.catch(() => undefined)
    await this.release?.()
  }

  /** 一次性票据：ticket → userId（60s 过期） */
  private readonly tickets = new Map<string, TicketRecord>()
  /** 在线订阅：userId → SSE 响应集合 */
  private readonly subscribers = new Map<string, Set<Response>>()

  /** 签发一次性票据（60s 有效，消费即焚） */
  issueTicket(userId: string): { ticket: string } {
    const ticket = randomBytes(24).toString('hex')
    this.tickets.set(ticket, { userId, expiresAt: Date.now() + AI_STREAM_TICKET_TTL_MS })
    setTimeout(() => this.tickets.delete(ticket), AI_STREAM_TICKET_TTL_MS).unref()
    return { ticket }
  }

  /** 票据换取订阅：校验存在性 + 有效期 + 单次消费 */
  consumeTicket(ticket: string): string {
    const record = this.tickets.get(ticket)
    this.tickets.delete(ticket)
    if (!record || record.expiresAt <= Date.now()) {
      throw businessError(AiErrorCode.STREAM_TICKET_INVALID.message, { code: AiErrorCode.STREAM_TICKET_INVALID })
    }
    return record.userId
  }

  /** 建立订阅：SSE 头 + 心跳注释，断开时自动注销 */
  subscribe(userId: string, res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    })
    res.write(': connected\n\n')

    let clients = this.subscribers.get(userId)
    if (!clients) {
      clients = new Set()
      this.subscribers.set(userId, clients)
    }
    clients.add(res)

    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000)
    res.on('close', () => {
      clearInterval(heartbeat)
      clients.delete(res)
      if (clients.size === 0)
        this.subscribers.delete(userId)
    })
  }

  /** 定向推送：用户不在线时静默丢弃（离线消息由轮询/下次进入会话补齐） */
  publish(userId: string, event: StreamEvent): void {
    const clients = this.subscribers.get(userId)
    if (!clients)
      return
    const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
    for (const client of clients) {
      client.write(frame)
    }
  }
}
