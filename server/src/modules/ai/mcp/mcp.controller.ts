/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: MCP 工具桥端点：站内工具以 MCP 协议对内网执行平面标准化输出，
 * @Public + @SkipSignature 豁免全局守卫，鉴权由 McpService 自行校验（Bearer 恒时比对）
 */
import { Body, Controller, Headers, HttpCode, NotFoundException, Post, Res } from '@nestjs/common'
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'

import { McpService } from './mcp.service'
import { Public } from '../../../common/decorators/public.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'

@ApiTags('AI员工-MCP工具桥')
@Controller('ai/mcp')
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  /** MCP 协议单端点（JSON-RPC 2.0，无状态；AI_MCP_TOKEN 未配置时整体 404 隐藏） */
  @ApiExcludeEndpoint()
  @Public()
  @SkipSignature()
  @HttpCode(200)
  @Post()
  async handle(
    @Body() body: unknown,
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-ai-worker-id') workerId: string | undefined,
    @Headers('x-ai-task-id') taskId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!this.mcpService.enabled)
      throw new NotFoundException()
    const result = await this.mcpService.handle(body, { authorization, workerId, taskId })
    if (!result.body) {
      res.status(result.status).send()
      return
    }
    res.status(result.status).json(result.body)
  }
}
