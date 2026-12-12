/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 图片转存队列控制器：提供图片任务列表查询与单条/批量重试接口
 */
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import { MediaTaskBatchRetryDto, MediaTaskPageDto } from './dto/media.dto'
import type { MediaBatchRetryResultVo, MediaTaskVo } from './dto/media.dto'
import { PimMediaService } from './media.service'

@ApiTags('商品中心-图片队列')
@Controller('pim/media-tasks')
export class PimMediaController {
  constructor(private readonly mediaService: PimMediaService) {}

  @ApiOperation({ summary: '分页查询图片转存任务队列' })
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_QUERY)
  @Get()
  async getPage(@Query() dto: MediaTaskPageDto): Promise<PageResult<MediaTaskVo>> {
    return this.mediaService.getPage(dto)
  }

  @ApiOperation({ summary: '批量重试失败的图片转存任务' })
  @OperateLog('商品中心', '批量重试图片任务')
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_RETRY)
  @Post('batch-retry')
  async batchRetry(@Body() dto: MediaTaskBatchRetryDto): Promise<MediaBatchRetryResultVo> {
    return this.mediaService.batchRetry(dto)
  }

  @ApiOperation({ summary: '单条重试失败的图片转存任务' })
  @OperateLog('商品中心', '重试图片任务')
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_RETRY)
  @Post(':id/retry')
  async retryOne(@Param('id') id: string): Promise<void> {
    await this.mediaService.retryOne(id)
  }
}
