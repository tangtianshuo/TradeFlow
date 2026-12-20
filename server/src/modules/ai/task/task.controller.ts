/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务控制器：派单、分页、详情（事件流回放）与撤单接口
 */
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { TaskCreateDto, TaskPageDto } from './dto/task.dto'
import type { TaskDetailVo, TaskVo } from './dto/task.dto'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiTaskService } from './task.service'

@ApiTags('AI员工-任务')
@Controller('ai/tasks')
export class AiTaskController {
  constructor(private readonly taskService: AiTaskService) {}

  @ApiOperation({ summary: '分页查询 AI 任务' })
  @RequirePermissions(AI_PERMISSION_CODES.TASK_QUERY)
  @Get()
  async getPage(@Query() dto: TaskPageDto, @CurrentUser() user: AuthUser): Promise<PageResult<TaskVo>> {
    return this.taskService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '任务详情（含事件流回放与审批单）' })
  @RequirePermissions(AI_PERMISSION_CODES.TASK_QUERY)
  @Get(':id')
  async getDetail(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<TaskDetailVo> {
    return this.taskService.getDetail(id, user.id)
  }

  @ApiOperation({ summary: '派单（落库并经 Outbox 派发执行）' })
  @OperateLog('AI员工', '任务派单')
  @RequirePermissions(AI_PERMISSION_CODES.TASK_CREATE)
  @Post()
  async create(@Body() dto: TaskCreateDto, @CurrentUser() user: AuthUser): Promise<string> {
    return this.taskService.create(dto, user.id)
  }

  @ApiOperation({ summary: '撤单（仅草稿与待审批状态）' })
  @OperateLog('AI员工', '任务撤单')
  @RequirePermissions(AI_PERMISSION_CODES.TASK_CANCEL)
  @Post(':id/cancel')
  async cancel(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.taskService.cancel(id, user.id)
  }
}
