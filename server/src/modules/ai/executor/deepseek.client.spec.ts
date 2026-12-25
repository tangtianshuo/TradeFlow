import { afterEach, describe, expect, it, jest } from '@jest/globals'

import { DeepseekClient } from './deepseek.client'

describe('DeepseekClient（DeepSeek-V4.1-Flash thinking 模式 reasoning_content 兼容）', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('应解析响应中的 reasoning_content 并在下一轮 assistant tool_calls 消息中原样回传', async () => {
    const fetchMock = jest.fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                content: '',
                reasoning_content: '先巡检独立站群状态',
                tool_calls: [
                  {
                    id: 'call_1',
                    function: { name: 'inspect_sites_ops', arguments: '{"abnormalOnly":false}' },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 45 },
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: '双站运行正常，SSL 证书均在有效期内。',
                reasoning_content: '汇总巡检结论',
              },
            },
          ],
          usage: { prompt_tokens: 200, completion_tokens: 30 },
        }),
      } as unknown as Response)

    globalThis.fetch = fetchMock

    const client = new DeepseekClient({} as never, {} as never)
    const config = { baseUrl: 'https://api.deepseek.com', apiKey: 'test-key', model: 'deepseek-flash' }
    const tools = [
      {
        name: 'inspect_sites_ops',
        description: '站群运维巡检',
        parameters: { type: 'object', properties: {} },
      },
    ]

    const turn1 = await client.chat(config, [{ role: 'user', content: '检查所有独立站状态' }], tools)
    expect(turn1.reasoningContent).toBe('先巡检独立站群状态')
    expect(turn1.toolCalls).toEqual([
      { id: 'call_1', name: 'inspect_sites_ops', arguments: '{"abnormalOnly":false}' },
    ])

    const turn2 = await client.chat(
      config,
      [
        { role: 'user', content: '检查所有独立站状态' },
        {
          role: 'assistant',
          content: turn1.content,
          reasoningContent: turn1.reasoningContent,
          toolCalls: turn1.toolCalls,
        },
        { role: 'tool', toolCallId: 'call_1', content: '{"summary":{"totalSites":2}}' },
      ],
      tools,
    )
    expect(turn2.content).toContain('双站运行正常')

    const rawBody = fetchMock.mock.calls[1]?.[1]?.body
    const secondReqBody = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
      model: string
      messages: Record<string, unknown>[]
    }
    expect(secondReqBody.model).toBe('deepseek-flash')
    expect(secondReqBody.messages[1]).toMatchObject({
      role: 'assistant',
      reasoning_content: '先巡检独立站群状态',
    })
  })

  it('chatStream 应支持跨 TCP 分片解析 SSE 增量（reasoning_content + 分片 tool_calls + content + 多模态消息序列化）', async () => {
    const encoder = new TextEncoder()
    const sseFragments = [
      'data: {"choices":[{"delta":{"reasoning_content":"先看产品图并"}}]}\n',
      'data: {"choices":[{"delta":{"reasoning_content":"检索站点列表","tool_calls":[{"index":0,"id":"call_99","function":{"name":"inspect_","arguments":"{\\"abnormal"}}]}}]}\n',
      // 模拟单行 JSON 被拆成两个 TCP chunk
      'data: {"choices":[{"finish_reason":"tool_calls","delta":{"tool_calls":[{"index":0,"function":{"name":"sites_ops","argum',
      'ents":"Only\\":true}"}}]}}]}\r\ndata: {"choices":[],"usage":{"prompt_tokens":310,"completion_tokens":58}}\n\ndata: [DONE]\n\n',
    ]

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of sseFragments) {
          controller.enqueue(encoder.encode(chunk))
        }
        controller.close()
      },
    })

    const streamTextFragments = [
      'data: {"choices":[{"delta":{"reasoning_content":"整理结论"}}]}\n',
      'data: {"choices":[{"delta":{"content":"已识别图片参数，"}}]}\n',
      'data: {"choices":[{"finish_reason":"stop","delta":{"content":"当前无异常站点。"}}],"usage":{"prompt_tokens":420,"completion_tokens":36}}\n',
      'data: [DONE]\n',
    ]
    const stream2 = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of streamTextFragments) {
          controller.enqueue(encoder.encode(chunk))
        }
        controller.close()
      },
    })

    const fetchMock = jest.fn<typeof fetch>()
      .mockResolvedValueOnce({ ok: true, status: 200, body: stream } as unknown as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, body: stream2 } as unknown as Response)

    globalThis.fetch = fetchMock

    const client = new DeepseekClient({} as never, {} as never)
    const config = { baseUrl: 'https://api.deepseek.com', apiKey: 'test-key', model: 'deepseek-flash' }
    const reasoningDeltas: string[] = []
    const textDeltas: string[] = []

    const multimodalUserMsg = {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: '核对这张铭牌图并巡检异常站点' },
        { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } },
      ],
    }

    const turn1 = await client.chatStream(
      config,
      [multimodalUserMsg],
      [{ name: 'inspect_sites_ops', description: '巡检', parameters: { type: 'object' } }],
      {
        onReasoningDelta: d => reasoningDeltas.push(d),
        onTextDelta: d => textDeltas.push(d),
      },
    )

    expect(turn1.reasoningContent).toBe('先看产品图并检索站点列表')
    expect(reasoningDeltas.join('')).toBe('先看产品图并检索站点列表')
    expect(turn1.toolCalls).toEqual([
      { id: 'call_99', name: 'inspect_sites_ops', arguments: '{"abnormalOnly":true}' },
    ])
    expect(turn1.usage).toEqual({ promptTokens: 310, completionTokens: 58 })

    const rawFirstBody = fetchMock.mock.calls[0]?.[1]?.body
    const firstReqBody = JSON.parse(typeof rawFirstBody === 'string' ? rawFirstBody : '{}') as {
      stream: boolean
      stream_options: { include_usage: boolean }
      messages: { role: string, content: unknown }[]
    }
    expect(firstReqBody.stream).toBe(true)
    expect(firstReqBody.stream_options).toEqual({ include_usage: true })
    expect(Array.isArray(firstReqBody.messages[0]?.content)).toBe(true)

    const turn2 = await client.chatStream(
      config,
      [
        multimodalUserMsg,
        {
          role: 'assistant',
          content: turn1.content,
          reasoningContent: turn1.reasoningContent,
          toolCalls: turn1.toolCalls,
        },
        { role: 'tool', toolCallId: 'call_99', content: '{"sites":[]}' },
      ],
      [],
      {
        onTextDelta: d => textDeltas.push(d),
      },
    )

    expect(turn2.content).toBe('已识别图片参数，当前无异常站点。')
    expect(textDeltas.join('')).toBe('已识别图片参数，当前无异常站点。')

    const rawSecondBody = fetchMock.mock.calls[1]?.[1]?.body
    const secondReqBody = JSON.parse(typeof rawSecondBody === 'string' ? rawSecondBody : '{}') as {
      messages: Record<string, unknown>[]
    }
    expect(secondReqBody.messages[1]).toMatchObject({
      role: 'assistant',
      content: '',
      reasoning_content: '先看产品图并检索站点列表',
    })
  })
})
