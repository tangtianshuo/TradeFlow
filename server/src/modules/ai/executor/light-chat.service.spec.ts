import { beforeEach, describe, expect, it, jest } from '@jest/globals'

import type { AiBudgetService } from './ai-budget.service'
import { AiToolRegistry, REPORT_TOOL_NAME } from './ai-tool.registry'
import type { AiTool } from './ai-tool.registry'
import type { DeepseekClient } from './deepseek.client'
import { LightChatService } from './light-chat.service'
import { AI_CHAT_LIGHT_STEP_LIMIT } from '../ai.constants'
import { AiWorkerEntity } from '../entities/ai-worker.entity'

const WORKER_ID = '00000000-0000-4000-8000-000000008011'

function buildWorker(): AiWorkerEntity {
  const worker = new AiWorkerEntity()
  worker.id = WORKER_ID
  worker.name = '询盘分诊员'
  worker.roleDesc = ''
  worker.ownerUserId = '00000000-0000-4000-8000-000000008001'
  worker.userId = '00000000-0000-4000-8000-000000008002'
  worker.roleId = '00000000-0000-4000-8000-000000008003'
  worker.modelProviderId = null
  worker.monthlyBudget = null
  worker.status = true
  return worker
}

function makeToolRegistry(lookupTool?: AiTool): AiToolRegistry {
  const tools: AiTool[] = [
    ...(lookupTool ? [lookupTool] : []),
  ]
  return {
    authorized: () => Promise.resolve([...tools]),
    listTools: () => tools,
    get: (name: string) => tools.find(tool => tool.spec.name === name),
    specs: () => tools.map(tool => tool.spec),
  } as unknown as AiToolRegistry
}

const RESOLVE = { baseUrl: 'https://api.test', apiKey: 'k', model: 'deepseek-test' }

describe('LightChatService（单聊轻对话小循环）', () => {
  let chat: jest.Mock<DeepseekClient['chat']>
  let budgetCalls: number

  beforeEach(() => {
    chat = jest.fn<DeepseekClient['chat']>()
    budgetCalls = 0
  })

  function buildService(lookupTool?: AiTool): LightChatService {
    const client = {
      resolveModelConfig: jest.fn(() => Promise.resolve(RESOLVE)),
      chat,
    } as unknown as DeepseekClient
    const budgetService = {
      run: jest.fn((_worker: unknown, call: () => unknown) => {
        budgetCalls += 1
        return call()
      }),
    } as unknown as AiBudgetService
    return new LightChatService(client, makeToolRegistry(lookupTool), budgetService)
  }

  it('仅将只读与预览工具提供给无任务上下文的单聊，过滤草稿写入与线上发布工具', async () => {
    chat.mockResolvedValue({ content: '请派单', toolCalls: [], finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 } })
    await buildService({ spec: { name: 'run_script' } } as AiTool).reply(buildWorker(), '统计数据')
    expect(chat.mock.calls[0][2]).toEqual([])
    await buildService({ spec: { name: 'publish_site_release' } } as AiTool).reply(buildWorker(), '发布站点')
    expect(chat.mock.calls[1][2]).toEqual([])
    await buildService({ spec: { name: 'inspect_sites_ops', description: '运维巡检', parameters: {} } } as AiTool).reply(buildWorker(), '看站点状态')
    expect((chat.mock.calls[2][2] ?? []).map(s => s.name)).toEqual(['inspect_sites_ops'])
  })

  it('直接文本回复应返回并携带 token 用量', async () => {
    chat.mockResolvedValue({
      content: '您好，库里有 1 条 LED 商品。',
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 200, completionTokens: 60 },
    })
    const reply = await buildService().reply(buildWorker(), '库里有什么')
    expect(reply.text).toContain('LED')
    expect(reply.tokenInput).toBe(200)
    expect(reply.tokenOutput).toBe(60)
    expect(budgetCalls).toBe(1)
  })

  it('模型工具调用应被执行并把结果回灌后答复（report_result 不在轻对话工具集）', async () => {
    chat
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [{ id: 'c1', name: 'query_orders', arguments: '{}' }],
        finishReason: 'tool_calls',
        usage: { promptTokens: 10, completionTokens: 10 },
      })
      .mockResolvedValueOnce({
        content: '订单查询完成。',
        toolCalls: [],
        finishReason: 'stop',
        usage: { promptTokens: 10, completionTokens: 10 },
      })
    const executed: string[] = []
    const lookupTool: AiTool = {
      spec: { name: 'query_orders', description: '查订单', parameters: { type: 'object', properties: {} } },
      execute: (args) => {
        executed.push(JSON.stringify(args))
        return Promise.resolve({ orders: [] })
      },
    }
    const reply = await buildService(lookupTool).reply(buildWorker(), '今日订单')
    expect(executed).toHaveLength(1)
    expect(reply.text).toBe('订单查询完成。')
    // report_result 不应出现在送模型工具清单中（轻对话不产出任务）
    const specNames = (chat.mock.calls[0]?.[2] ?? []).map(spec => spec.name)
    expect(specNames).not.toContain(REPORT_TOOL_NAME)
  })

  it('步数耗尽应抛错（不无限循环）', async () => {
    chat.mockResolvedValue({
      content: null,
      toolCalls: [{ id: 'cx', name: 'query_orders', arguments: '{}' }],
      finishReason: 'tool_calls',
      usage: { promptTokens: 5, completionTokens: 5 },
    })
    const lookupTool: AiTool = {
      spec: { name: 'query_orders', description: '查订单', parameters: { type: 'object', properties: {} } },
      execute: () => Promise.resolve({ orders: [] }),
    }
    await expect(buildService(lookupTool).reply(buildWorker(), 'x')).rejects.toThrow()
    expect(chat).toHaveBeenCalledTimes(AI_CHAT_LIGHT_STEP_LIMIT)
  })
})
