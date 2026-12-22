/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板控制器：overview 聚合、drill 实时钻取、sync-status、sources、sync-logs 与手动触发六端点
 */
import { Body, Controller, Get, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { BoardSyncService } from './board-sync.service'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES } from '../permissions'
import { BoardService } from './board.service'
// 注意：作为 @Query()/@Body() 元类型的 DTO 类必须值导入（import type 会在运行时擦除，
// design:paramtypes 退化为 Object，ValidationPipe 的 whitelist 将拒绝全部字段）
import {
  BoardDrillDto,
  BoardOverviewDto,
  BoardSyncLogPageDto,
  BoardSyncTriggerDto,
} from './dto/board.dto'
import type {
  BoardDrillVo,
  BoardOverviewVo,
  BoardSourcesVo,
  BoardSyncLogVo,
  BoardSyncStatusVo,
  BoardSyncTriggerVo,
} from './dto/board.dto'

@ApiTags('增长运营-获客看板')
@ApiBearerAuth()
@Controller('growth')
export class GrowthBoardController {
  constructor(
    private readonly boardService: BoardService,
    private readonly boardSyncService: BoardSyncService,
  ) {}

  @ApiOperation({ summary: '获客看板聚合主端点（KPI + 五类图表 + 健康卡一次返回）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/overview')
  async getOverview(@Query() dto: BoardOverviewDto): Promise<BoardOverviewVo> {
    return this.boardService.getOverview(dto)
  }

  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/categories')
  getCategories() {
    return this.boardService.getCategories()
  }

  @ApiOperation({ summary: '明细钻取（实时检索平台，pageSize ≤ 20）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/drill')
  async getDrill(@Query() dto: BoardDrillDto): Promise<BoardDrillVo> {
    return this.boardService.getDrill(dto)
  }

  @ApiOperation({ summary: '同步状态（纯本地查询，零平台调用）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/sync-status')
  async getSyncStatus(): Promise<BoardSyncStatusVo> {
    return this.boardService.getSyncStatus()
  }

  @ApiOperation({ summary: '数据源健康（平台 getDatasets 实时与准入常量合并）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/sources')
  async getSources(): Promise<BoardSourcesVo> {
    return this.boardService.getSources()
  }

  @ApiOperation({ summary: '同步批次日志分页（数据质量对账明细）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_QUERY)
  @Get('board/sync-logs')
  async getSyncLogs(@Query() dto: BoardSyncLogPageDto): Promise<PageResult<BoardSyncLogVo>> {
    return this.boardService.getSyncLogs(dto)
  }

  @ApiOperation({ summary: '手动触发看板数据同步（缺省全部启用来源 + 授标环）' })
  @OperateLog('获客看板', '触发数据同步')
  @RequirePermissions(GROWTH_PERMISSION_CODES.BOARD_SYNC)
  @Post('board/sync')
  async triggerSync(@Body() dto: BoardSyncTriggerDto): Promise<BoardSyncTriggerVo> {
    return this.boardSyncService.triggerSync(dto)
  }
}
