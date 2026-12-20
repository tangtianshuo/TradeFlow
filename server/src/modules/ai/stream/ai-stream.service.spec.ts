import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Response } from 'express'

import { AiStreamService } from './ai-stream.service'
import { AI_STREAM_TICKET_TTL_MS } from '../ai.constants'

describe('AiStreamService（票据与定向推送）', () => {
  let service: AiStreamService

  beforeEach(() => {
    service = new AiStreamService({} as never)
  })

  it('票据消费后应失效（一次性语义）', () => {
    const { ticket } = service.issueTicket('user-1')
    expect(service.consumeTicket(ticket)).toBe('user-1')
    expect(() => service.consumeTicket(ticket)).toThrow()
  })

  it('未消费的票据到期也会释放', () => {
    jest.useFakeTimers()
    try {
      service.issueTicket('user')
      jest.advanceTimersByTime(AI_STREAM_TICKET_TTL_MS)
      expect((service as unknown as { tickets: Map<string, unknown> }).tickets.size).toBe(0)
    }
    finally {
      jest.useRealTimers()
    }
  })

  it('过期票据应拒绝（60s 有效期窗口）', () => {
    const { ticket } = service.issueTicket('user-1')
    // 直接触发时间过期：把 TTL 视窗前的记录置为过期（等价于等待 60s，不真实 sleep）
    const expired = (service as unknown as { tickets: Map<string, { userId: string, expiresAt: number }> }).tickets
    expired.set(ticket, { userId: 'user-1', expiresAt: Date.now() - AI_STREAM_TICKET_TTL_MS - 1 })
    expect(() => service.consumeTicket(ticket)).toThrow()
  })

  it('推送应只到达目标用户的订阅者', () => {
    const frames: string[] = []
    const close: (() => void)[] = []
    const resOf = (sink: string[]) => ({
      write: (frame: string) => sink.push(frame),
      writeHead: () => undefined,
      on: (_event: string, listener: () => void) => close.push(listener),
    } as unknown as Response)

    service.consumeTicket(service.issueTicket('user-1').ticket)
    service.consumeTicket(service.issueTicket('user-2').ticket)
    service.subscribe('user-1', resOf(frames))
    service.subscribe('user-2', resOf([]))

    service.publish('user-1', { type: 'task.changed', taskId: 't-1', summary: '任务完成' })
    for (const disconnect of close)
      disconnect()
    const eventFrames = frames.filter(frame => frame.startsWith('event:'))
    expect(eventFrames).toHaveLength(1)
    expect(eventFrames[0]).toContain('event: task.changed')
    expect(eventFrames[0]).toContain('"taskId":"t-1"')
  })

  it('离线用户推送应静默丢弃', () => {
    expect(() => service.publish('nobody', { type: 'task.changed', taskId: 't-1', summary: 'x' })).not.toThrow()
  })
})
