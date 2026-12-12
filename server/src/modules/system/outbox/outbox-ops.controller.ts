/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Outbox 异常队列运维控制器：提供状态可观测、分页/详情检索及人工重放/取消/批量取消接口
 */
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions, SYSTEM_PERMISSION_CODES } from '../permissions'
import { OutboxBatchCancelDto, OutboxCancelDto, OutboxTaskPageDto } from './dto/outbox-ops.dto'
import type {
  OutboxBatchCancelResultVo,
  OutboxStatusVo,
  OutboxTaskDetailVo,
  OutboxTaskVo,
} from './dto/outbox-ops.dto'
import { OutboxOpsService } from './outbox-ops.service'

@ApiTags('异步任务队列')
@Controller('system/outbox')
export class OutboxOpsController {
  constructor(private readonly outboxOpsService: OutboxOpsService) {}

  @ApiOperation({ summary: '查询 Outbox 队列状态与 PAUSE_OUTBOUND 开关' })
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_QUERY)
  @Get('status')
  async getStatus(): Promise<OutboxStatusVo> {
    return this.outboxOpsService.getStatus()
  }

  @ApiOperation({ summary: '分页查询 Outbox 任务' })
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_QUERY)
  @Get('tasks')
  async getPage(@Query() dto: OutboxTaskPageDto): Promise<PageResult<OutboxTaskVo>> {
    return this.outboxOpsService.getPage(dto)
  }

  @ApiOperation({ summary: '查询 Outbox 任务详情（payload 脱敏）' })
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_QUERY)
  @Get('tasks/:id')
  async getDetail(@Param('id') id: string): Promise<OutboxTaskDetailVo> {
    return this.outboxOpsService.getDetail(id)
  }

  @ApiOperation({ summary: '批量取消待执行或异常任务（用于恢复演练清理）' })
  @OperateLog('异步任务队列', '批量取消任务')
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_CANCEL)
  @Post('tasks/batch-cancel')
  async batchCancelTasks(
    @CurrentUser() user: AuthUser,
    @Body() dto: OutboxBatchCancelDto,
  ): Promise<OutboxBatchCancelResultVo> {
    return this.outboxOpsService.batchCancelTasks(dto, user.id)
  }

  @ApiOperation({ summary: '重放 DEAD / UNKNOWN 异常任务' })
  @OperateLog('异步任务队列', '重放任务')
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_REPLAY)
  @Post('tasks/:id/replay')
  async replayTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.outboxOpsService.replayTask(id, user.id)
  }

  @ApiOperation({ summary: '取消 PENDING / DEAD / UNKNOWN 任务' })
  @OperateLog('异步任务队列', '取消任务')
  @RequirePermissions(SYSTEM_PERMISSION_CODES.OUTBOX_CANCEL)
  @Post('tasks/:id/cancel')
  async cancelTask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: OutboxCancelDto,
  ): Promise<void> {
    await this.outboxOpsService.cancelTask(id, dto.reason, user.id)
  }
}
