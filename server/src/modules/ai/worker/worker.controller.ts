/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工卡控制器：分页、详情、增改删与授权接口
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { WorkerCreateDto, WorkerGrantDto, WorkerPageDto, WorkerUpdateDto } from './dto/worker.dto'
import type { WorkerDetailVo, WorkerVo } from './dto/worker.dto'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiWorkerService } from './worker.service'

@ApiTags('AI员工-员工卡')
@Controller('ai/workers')
export class AiWorkerController {
  constructor(private readonly workerService: AiWorkerService) {}

  @ApiOperation({ summary: '分页查询 AI 员工' })
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_QUERY)
  @Get()
  async getPage(@Query() dto: WorkerPageDto): Promise<PageResult<WorkerVo>> {
    return this.workerService.getPage(dto)
  }

  @ApiOperation({ summary: '查询 AI 员工详情（附授权清单）' })
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_QUERY)
  @Get(':id')
  async getDetail(@Param('id') id: string): Promise<WorkerDetailVo> {
    return this.workerService.getDetail(id)
  }

  @ApiOperation({ summary: '创建 AI 员工（联动建服务账号与专属角色）' })
  @OperateLog('AI员工', '新增员工')
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_SAVE)
  @Post()
  async create(@Body() dto: WorkerCreateDto): Promise<string> {
    return this.workerService.create(dto)
  }

  @ApiOperation({ summary: '编辑 AI 员工' })
  @OperateLog('AI员工', '修改员工')
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_SAVE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: WorkerUpdateDto): Promise<void> {
    await this.workerService.update(id, dto)
  }

  @ApiOperation({ summary: '全量重绑 AI 员工授权' })
  @OperateLog('AI员工', '员工授权')
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_GRANT)
  @Put(':id/grant')
  async grant(@Param('id') id: string, @Body() dto: WorkerGrantDto): Promise<void> {
    await this.workerService.grant(id, dto)
  }

  @ApiOperation({ summary: '软删 AI 员工' })
  @OperateLog('AI员工', '删除员工')
  @RequirePermissions(AI_PERMISSION_CODES.WORKER_DELETE)
  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    await this.workerService.remove(id)
  }
}
