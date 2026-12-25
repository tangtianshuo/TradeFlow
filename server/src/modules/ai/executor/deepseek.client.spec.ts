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
})
