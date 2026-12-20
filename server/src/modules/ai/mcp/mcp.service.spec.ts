import { beforeEach, describe, expect, it, jest } from '@jest/globals'

import { AI_MCP_SERVER_INFO } from '../ai.constants'
import { McpService } from './mcp.service'
import { ScriptPendingApprovalError } from '../executor/ai-tool.registry'
import type { AiToolRegistry } from '../executor/ai-tool.registry'
import type { AiTaskService } from '../task/task.service'
import type { AiWorkerService } from '../worker/worker.service'

const WORKER_ID = '00000000-0000-4000-8000-000000006041'
const TASK_ID = '00000000-0000-4000-8000-000000006042'
const TOKEN = 'mcp-test-token'

/** 测试工具（与 registry.authorized 返回形态一致：spec + execute） */
interface StubTool {
  spec: { name: string, description: string, parameters: Record<string, unknown> }
  execute: (args: Record<string, unknown>, ctx: { taskId: string, workerId: string, bizRef: string | null }) => Promise<Record<string, unknown>>
}

function makeRegistry(tools: StubTool[]): AiToolRegistry {
  return {
    authorized: () => Promise.resolve(tools),
  } as unknown as AiToolRegistry
}

function makeService(
  config: { token?: string },
  workers: { executionAccess: (workerId: string) => Promise<unknown> },
  tools: StubTool[],
  taskService?: { getExistsTask?: (id: string) => Promise<unknown>, appendEvent?: (taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void> },
) {
  const configService = {
    get: (key: string) => (key === 'ai.mcp.token' ? config.token ?? '' : undefined),
  }
  const taskStub = {
    getExistsTask: taskService?.getExistsTask ?? (() => Promise.resolve({ id: TASK_ID, workerId: WORKER_ID, bizRef: null })),
    appendEvent: taskService?.appendEvent
      ?? jest.fn<(taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void>>(),
  }
  return new McpService(
    configService as never,
    makeRegistry(tools),
    workers as unknown as AiWorkerService,
    taskStub as AiTaskService,
  )
}

const baseTool: StubTool = {
  spec: { name: 'query_orders', description: '查询订单', parameters: { type: 'object', properties: {} } },
  execute: () => Promise.resolve({ orders: [] }),
}

describe('McpService（MCP 工具桥协议分发）', () => {
  describe('端点可用性与鉴权', () => {
    it('AI_MCP_TOKEN 未配置时端点整体禁用', () => {
      const service = makeService({ token: '' }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      expect(service.enabled).toBe(false)
    })

    it('配置令牌后端点启用', () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      expect(service.enabled).toBe(true)
    })

    it('Bearer 缺失或错误时返回 401', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const missing = await service.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, {})
      const wrong = await service.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { authorization: 'Bearer wrong' })
      expect(missing.status).toBe(401)
      expect(missing.body).toBeNull()
      expect(wrong.status).toBe(401)
    })

    it('Bearer 正确时放行', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { authorization: `Bearer ${TOKEN}` })
      expect(result.status).toBe(200)
      expect(result.body?.result).toBeDefined()
    })
  })

  describe('initialize 握手', () => {
    let service: McpService
    beforeEach(() => {
      service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
    })

    it('支持版本原样回显并宣告 serverInfo 与工具能力', async () => {
      const { body } = await service.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { authorization: `Bearer ${TOKEN}` })
      const result = body?.result as Record<string, unknown>
      expect(result.protocolVersion).toBe('2025-06-18')
      expect(result.serverInfo).toEqual(AI_MCP_SERVER_INFO)
      expect(result.capabilities).toEqual({ tools: { listChanged: false } })
      expect(body?.id).toBe(1)
    })

    it('未知版本以服务器最新支持版响应', async () => {
      const { body } = await service.handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, { authorization: `Bearer ${TOKEN}` })
      expect((body?.result as Record<string, unknown>).protocolVersion).toBe('2025-06-18')
    })
  })

  describe('通知与请求形态', () => {
    it('通知（无 id）返回 202 空体不应答', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, { authorization: `Bearer ${TOKEN}` })
      expect(result.status).toBe(202)
      expect(result.body).toBeNull()
    })

    it('批量请求被拒绝（-32600）', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle([{ jsonrpc: '2.0', id: 1, method: 'initialize' }], { authorization: `Bearer ${TOKEN}` })
      expect(result.status).toBe(400)
      expect(result.body?.error?.code).toBe(-32600)
    })

    it('非对象请求体按解析失败处理（-32700）', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle('not-an-object', { authorization: `Bearer ${TOKEN}` })
      expect(result.status).toBe(400)
      expect(result.body?.error?.code).toBe(-32700)
    })

    it('未知方法返回 -32601', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', id: 3, method: 'resources/list' }, { authorization: `Bearer ${TOKEN}` })
      expect(result.body?.error?.code).toBe(-32601)
    })
  })

  describe('tools/list 与身份校验', () => {
    it('缺少 X-AI-Worker-Id 请求头返回 -32602', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { authorization: `Bearer ${TOKEN}` })
      expect(result.body?.error?.code).toBe(-32602)
    })

    it('员工不存在或停用（授权校验抛错）返回 -32602', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.reject(new Error('disabled'))) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID })
      expect(result.body?.error?.code).toBe(-32602)
    })

    it('工具清单按授权裁剪并以 inputSchema 输出', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle({ jsonrpc: '2.0', id: 6, method: 'tools/list' }, { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID })
      const tools = (result.body?.result as { tools: { name: string, inputSchema: unknown }[] }).tools
      expect(tools).toHaveLength(1)
      expect(tools[0].name).toBe('query_orders')
      expect(tools[0].inputSchema).toBeDefined()
    })
  })

  describe('tools/call 执行', () => {
    it('正常执行回 structuredContent 并写任务事件流', async () => {
      const appendEvent = jest.fn<(taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void>>()
      const service = makeService(
        { token: TOKEN },
        { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) },
        [{ ...baseTool, execute: () => Promise.resolve({ orders: [{ orderNo: 'SO-1' }] }) }],
        { appendEvent },
      )
      const result = await service.handle(
        { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'query_orders', arguments: { keyword: 'SO' } } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID, taskId: TASK_ID },
      )
      const call = result.body?.result as { content: { type: string, text: string }[], structuredContent: Record<string, unknown>, isError?: boolean }
      expect(call.isError).toBeFalsy()
      expect(call.structuredContent).toEqual({ orders: [{ orderNo: 'SO-1' }] })
      expect(call.content[0].text).toContain('SO-1')
      const eventTypes = appendEvent.mock.calls.map(item => item[2])
      expect(eventTypes).toEqual(['tool_call', 'tool_result'])
    })

    it('未知工具或无权调用返回 isError 可读错误', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [baseTool])
      const result = await service.handle(
        { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'lookup_customers', arguments: {} } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID },
      )
      const call = result.body?.result as { isError: boolean, content: { text: string }[] }
      expect(call.isError).toBe(true)
      expect(call.content[0].text).toContain('lookup_customers')
    })

    it('工具执行抛错映射为 isError 结果', async () => {
      const service = makeService(
        { token: TOKEN },
        { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) },
        [{ ...baseTool, execute: () => Promise.reject(new Error('工具授权已失效')) }],
      )
      const result = await service.handle(
        { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'query_orders', arguments: {} } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID },
      )
      const call = result.body?.result as { isError: boolean, content: { text: string }[] }
      expect(call.isError).toBe(true)
      expect(call.content[0].text).toContain('工具授权已失效')
    })

    it('run_script 无任务上下文时拒绝执行', async () => {
      const service = makeService({ token: TOKEN }, { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) }, [
        { ...baseTool, spec: { ...baseTool.spec, name: 'run_script' }, execute: () => Promise.resolve({}) },
      ])
      const result = await service.handle(
        { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'run_script', arguments: { script: 'echo hi', language: 'bash', purpose: '测试' } } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID },
      )
      const call = result.body?.result as { isError: boolean, content: { text: string }[] }
      expect(call.isError).toBe(true)
      expect(call.content[0].text).toContain('任务上下文')
    })

    it('任务不属于该员工时拒绝携带上下文', async () => {
      const service = makeService(
        { token: TOKEN },
        { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) },
        [baseTool],
        { getExistsTask: () => Promise.resolve({ id: TASK_ID, workerId: '00000000-0000-4000-8000-000000006099', bizRef: null }) },
      )
      const result = await service.handle(
        { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'query_orders', arguments: {} } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID, taskId: TASK_ID },
      )
      const call = result.body?.result as { isError: boolean, content: { text: string }[] }
      expect(call.isError).toBe(true)
      expect(call.content[0].text).toContain('不属于该员工')
    })

    it('脚本送审信号映射为 pendingApproval 控制流（非错误）', async () => {
      const appendEvent = jest.fn<(taskId: string, payload: Record<string, unknown>, eventType: string) => Promise<void>>()
      const service = makeService(
        { token: TOKEN },
        { executionAccess: jest.fn(() => Promise.resolve({ worker: { enableCodeExec: false }, codes: new Set<string>() })) },
        [{
          ...baseTool,
          spec: { ...baseTool.spec, name: 'run_script' },
          execute: () => Promise.reject(new ScriptPendingApprovalError()),
        }],
        { appendEvent },
      )
      const result = await service.handle(
        { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'run_script', arguments: { script: 'echo', language: 'bash', purpose: '测试' } } },
        { authorization: `Bearer ${TOKEN}`, workerId: WORKER_ID, taskId: TASK_ID },
      )
      const call = result.body?.result as { isError?: boolean, structuredContent: Record<string, unknown> }
      expect(call.isError).toBeFalsy()
      expect(call.structuredContent.pendingApproval).toBe(true)
      const eventTypes = appendEvent.mock.calls.map(item => item[2])
      expect(eventTypes).toContain('system')
    })
  })
})
