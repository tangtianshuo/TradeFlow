/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: MCP 工具桥协议服务：JSON-RPC 2.0 分发（initialize / tools/list / tools/call），
 * 站内工具以 MCP 协议标准化输出，按 AI 员工实时授权裁剪（设计见 docs/AI员工/AI员工MCP工具桥设计.md）
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createHash, timingSafeEqual } from 'node:crypto'

import { AI_MCP_PROTOCOL_VERSIONS, AI_MCP_SERVER_INFO } from '../ai.constants'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiToolRegistry, ScriptPendingApprovalError } from '../executor/ai-tool.registry'
import type { ToolContext } from '../executor/ai-tool.registry'
import { AiTaskService } from '../task/task.service'
import { AiWorkerService } from '../worker/worker.service'

/** JSON-RPC 2.0 标准错误码 */
const JSON_RPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
} as const

/** 工具结果事件载荷截断长度（与 loop 回放留档口径一致） */
const PAYLOAD_MAX_CHARS = 2000

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** MCP tools/call 结果（content 文本 + structuredContent 结构化载荷） */
export interface McpToolCallResult {
  content: { type: 'text', text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

/** JSON-RPC 2.0 响应体 */
export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number | string | null
  result?: unknown
  error?: { code: number, message: string }
}

/** 协议分发结果：status 为 HTTP 语义（JSON-RPC 业务错误以 200 + error body 表达） */
export interface McpHandleResult {
  status: 200 | 202 | 400 | 401 | 403
  body: JsonRpcResponse | null
}

/** 请求侧上下文（controller 从 HTTP 头与体提取） */
export interface McpRequestContext {
  authorization?: string
  workerId?: string
  taskId?: string
}

/** 单条请求的 JSON-RPC 请求体形态 */
interface JsonRpcRequest {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: Record<string, unknown>
}

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name)

  constructor(
    private readonly configService: ConfigService,
    private readonly toolRegistry: AiToolRegistry,
    private readonly workers: AiWorkerService,
    private readonly taskService: AiTaskService,
  ) {}

  /** 端点可用性：AI_MCP_TOKEN 未配置即整体禁用（404，不暴露端点存在性） */
  get enabled(): boolean {
    return Boolean(this.configService.get<string>('ai.mcp.token'))
  }

  /** 协议分发入口：鉴权 → 方法路由 → 结果映射（单测主战场，controller 保持薄壳） */
  async handle(rawBody: unknown, request: McpRequestContext): Promise<McpHandleResult> {
    if (!this.matchToken(request.authorization))
      return { status: 401, body: null }

    if (Array.isArray(rawBody))
      return this.errorResponse(null, JSON_RPC.INVALID_REQUEST, '不支持批量请求（JSON-RPC batch）', 400)
    if (!this.isObject(rawBody))
      return this.errorResponse(null, JSON_RPC.PARSE_ERROR, '请求体不是合法的 JSON-RPC 消息', 400)

    const message = rawBody as JsonRpcRequest
    const isNotification = !('id' in message)
    const id = typeof message.id === 'number' || typeof message.id === 'string' ? message.id : null

    // 通知（无 id）：initialized 等生命周期通知静默受理，不应答
    if (isNotification)
      return { status: 202, body: null }

    if (typeof message.method !== 'string')
      return this.errorResponse(id, JSON_RPC.INVALID_REQUEST, '缺少 method 字段', 400)

    if (message.method === 'initialize')
      return { status: 200, body: { jsonrpc: '2.0', id, result: this.initializeResult(message.params) } }

    // 工具面方法需要员工身份（header 声明，服务端实时校验授权）
    if (message.method === 'tools/list' || message.method === 'tools/call') {
      const workerId = request.workerId ?? ''
      if (!UUID_RE.test(workerId))
        return this.errorResponse(id, JSON_RPC.INVALID_PARAMS, '缺少合法的 X-AI-Worker-Id 请求头', 400)
      try {
        await this.workers.executionAccess(workerId)
      }
      catch {
        return this.errorResponse(id, JSON_RPC.INVALID_PARAMS, '员工不存在或已停用', 400)
      }
      if (message.method === 'tools/list')
        return { status: 200, body: { jsonrpc: '2.0', id, result: await this.listTools(workerId) } }
      return { status: 200, body: { jsonrpc: '2.0', id, result: await this.callTool(message.params, workerId, request.taskId) } }
    }

    return this.errorResponse(id, JSON_RPC.METHOD_NOT_FOUND, `未知方法：${message.method}`, 200)
  }

  /** Bearer 恒时比对（先哈希抹平长度差异，避免 timingSafeEqual 等长前置检查） */
  private matchToken(raw: string | undefined): boolean {
    const expected = this.configService.get<string>('ai.mcp.token') ?? ''
    const provided = /^Bearer\s+(.+)$/i.exec(raw ?? '')?.[1] ?? ''
    if (!expected)
      return false
    const digest = (value: string) => createHash('sha256').update(value).digest()
    return timingSafeEqual(digest(expected), digest(provided))
  }

  /** initialize 握手：版本协商 + 能力宣告（无状态，不建 session） */
  private initializeResult(params: Record<string, unknown> | undefined) {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : ''
    const negotiated = (AI_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
      ? requested
      : AI_MCP_PROTOCOL_VERSIONS[0]
    return {
      protocolVersion: negotiated,
      capabilities: { tools: { listChanged: false } },
      serverInfo: AI_MCP_SERVER_INFO,
    }
  }

  /** 工具清单：按员工实时授权裁剪（与 loop 同一实现源） */
  private async listTools(workerId: string) {
    const tools = await this.toolRegistry.authorized(workerId)
    this.logger.log(`MCP tools/list [workerId=${workerId}] ${tools.length} 个工具`)
    return {
      tools: tools.map(tool => ({
        name: tool.spec.name,
        description: tool.spec.description,
        inputSchema: tool.spec.parameters,
      })),
    }
  }

  /** 工具调用：任务上下文校验 → 执行（闭包内实时重查 + 数据范围） → 结果 / 送审信号映射 */
  private async callTool(
    params: Record<string, unknown> | undefined,
    workerId: string,
    taskIdHeader?: string,
  ): Promise<McpToolCallResult> {
    const name = typeof params?.name === 'string' ? params.name : ''
    const rawArgs = params?.arguments
    const args = this.isObject(rawArgs) ? rawArgs : {}
    if (!name)
      return this.toolError('缺少工具名（params.name）')

    const tools = await this.toolRegistry.authorized(workerId)
    const tool = tools.find(item => item.spec.name === name)
    if (!tool)
      return this.toolError(`未知工具或无权调用：${name}`)

    // 任务上下文：run_script 建审批单必须挂任务；携带时校验归属
    let task: AiTaskEntity | null = null
    if (taskIdHeader) {
      if (!UUID_RE.test(taskIdHeader))
        return this.toolError('X-AI-Task-Id 不是合法任务标识')
      task = await this.taskService.getExistsTask(taskIdHeader)
      if (task.workerId !== workerId)
        return this.toolError('任务不属于该员工，拒绝携带该任务上下文调用')
    }
    if (name === 'run_script' && !task)
      return this.toolError('代码执行须在任务上下文中进行：请由任务执行平面携带 X-AI-Task-Id 调用（脚本审批卡挂在任务回放流）')

    const ctx: ToolContext = { taskId: task?.id ?? '', workerId, bizRef: task?.bizRef ?? null }
    if (task)
      await this.taskService.appendEvent(task.id, { tool: name, arguments: this.truncate(JSON.stringify(args)) }, 'tool_call')
    this.logger.log(`MCP tools/call [workerId=${workerId}] tool=${name}${task ? ` taskId=${task.id}` : ''}`)

    try {
      const result = await tool.execute(args, ctx)
      if (task)
        await this.taskService.appendEvent(task.id, { tool: name, result: this.truncate(JSON.stringify(result)) }, 'tool_result')
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      }
    }
    catch (err: unknown) {
      // 送审控制流：非错误——任务已冻结待主人决议，执行平面应停止本轮工具循环等待恢复
      if (err instanceof ScriptPendingApprovalError) {
        const payload = { pendingApproval: true, message: '脚本已送审，任务冻结待主人批准后恢复执行' }
        if (task) {
          await this.taskService.appendEvent(task.id, { message: payload.message }, 'system')
          await this.taskService.appendEvent(task.id, { tool: name, result: this.truncate(JSON.stringify(payload)) }, 'tool_result')
        }
        return { content: [{ type: 'text', text: payload.message }], structuredContent: payload }
      }
      const message = err instanceof Error ? err.message : String(err)
      if (task)
        await this.taskService.appendEvent(task.id, { tool: name, result: this.truncate(message) }, 'tool_result')
      return { content: [{ type: 'text', text: message }], isError: true }
    }
  }

  private toolError(message: string): McpToolCallResult {
    return { content: [{ type: 'text', text: message }], isError: true }
  }

  private errorResponse(id: number | string | null, code: number, message: string, status: McpHandleResult['status']): McpHandleResult {
    return { status, body: { jsonrpc: '2.0', id, error: { code, message } } }
  }

  private isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }

  private truncate(text: string): string {
    return text.length > PAYLOAD_MAX_CHARS ? `${text.slice(0, PAYLOAD_MAX_CHARS)}…` : text
  }
}
