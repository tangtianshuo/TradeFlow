import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildSignString, hmacSha256Hex } from '@/api/signature'

import { streamAiChatMessageApi } from './chat'

describe('AI 流式对话 SSE 客户端', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SIGN_SECRET', 'unit-test-secret')
    localStorage.clear()
    localStorage.setItem('N1_TOKEN', 'jwt-test-token')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('注入 HMAC 签名头与 Bearer Token，并正确解析跨 chunk 拆分的 SSE 事件帧', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      'event: user_message\ndata: {"userMessage":{"id":"m1","seq":1,"senderType":0,"senderId":"u1","contentType":0,"content":{"text":"巡检"},"taskRef":null,"createTime":1}}\n\n',
      'event: reasoning_delta\ndata: {"delta":"思考部',
      '分A"}\r\n\r\nevent: tool_start\r\ndata: {"stepId":"s1","tool":"inspect_sites_ops","label":"站群健康巡检"}\r\n\r\n',
      'event: tool_end\ndata: {"stepId":"s1","tool":"inspect_sites_ops","label":"站群健康巡检","status":"done","durationMs":95,"cards":[{"kind":"outbox_health","statusSummary":{"COMPLETED":12},"abnormalTasks":[]}]}\n\n',
      'event: text_delta\ndata: {"delta":"巡检完毕"}\n\nevent: done\ndata: {"reply":{"id":"m2","seq":2,"senderType":1,"senderId":"w1","contentType":0,"content":{"text":"巡检完毕"},"taskRef":null,"createTime":2}}\n\n',
    ]

    let capturedUrl = ''
    let capturedInit: RequestInit | undefined

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const text of chunks)
          controller.enqueue(encoder.encode(text))
        controller.close()
      },
    })

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      capturedUrl = url
      capturedInit = init
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      })
    }))

    const events: string[] = []
    await streamAiChatMessageApi({
      conversationId: 'conv-42',
      content: '巡检',
      clientMessageId: 'cid-001',
      attachmentIds: ['att-1'],
      callbacks: {
        onUserMessage: ({ userMessage }) => events.push(`user:${userMessage.id}`),
        onReasoningDelta: ({ delta }) => events.push(`reason:${delta}`),
        onToolStart: ({ stepId, tool }) => events.push(`start:${stepId}:${tool}`),
        onToolEnd: ({ stepId, durationMs, cards }) => events.push(`end:${stepId}:${durationMs}:${cards?.[0]?.kind}`),
        onTextDelta: ({ delta }) => events.push(`text:${delta}`),
        onDone: ({ reply }) => events.push(`done:${reply?.id}`),
      },
    })

    expect(capturedUrl).toContain('/ai/conversations/conv-42/messages/stream')
    const headers = capturedInit?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer jwt-test-token')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers.sign).toMatch(/^[a-f0-9]{64}$/)
    expect(headers.timestamp).toMatch(/^\d+$/)
    expect(headers.noncestr).toMatch(/^[a-f0-9]{32}$/)
    const expectedBody = JSON.stringify({
      content: '巡检',
      clientMessageId: 'cid-001',
      attachmentIds: ['att-1'],
    })
    expect(capturedInit?.body).toBe(expectedBody)
    expect(headers.sign).toBe(
      hmacSha256Hex(
        buildSignString('POST', '/api/ai/conversations/conv-42/messages/stream', expectedBody, headers.timestamp!, headers.noncestr!),
        'unit-test-secret',
      ),
    )

    expect(events).toEqual([
      'user:m1',
      'reason:思考部分A',
      'start:s1:inspect_sites_ops',
      'end:s1:95:outbox_health',
      'text:巡检完毕',
      'done:m2',
    ])
  })
})
