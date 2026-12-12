/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 销售订单控制器：幂等转单、订单列表/全景详情、关单检查与执行关单接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { ORDER_PERMISSION_CODES } from '../permissions'
import {
  ConvertQuoteToOrderDto,
  OrderCloseDto,
  SalesOrderPageDto,
} from './dto/sales-order.dto'
import type {
  ConvertQuoteToOrderVo,
  OrderCloseCheckResultVo,
  OrderSalesOrderVo,
} from './dto/sales-order.dto'
import { OrderSalesOrderService } from './sales-order.service'

@ApiTags('交易履约-销售订单')
@ApiBearerAuth()
@Controller('order/sales-orders')
export class OrderSalesOrderController {
  constructor(private readonly salesOrderService: OrderSalesOrderService) {}

  @ApiOperation({ summary: '确认报价同事务幂等转单' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_CREATE)
  @OperateLog('销售订单', '报价转单')
  @Post('from-quote')
  async convertFromQuote(
    @Body() dto: ConvertQuoteToOrderDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConvertQuoteToOrderVo> {
    return this.salesOrderService.convertFromQuote(dto, user.id)
  }

  @ApiOperation({ summary: '分页查询销售订单' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_QUERY)
  @Get()
  async getPage(
    @Query() dto: SalesOrderPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<OrderSalesOrderVo>> {
    return this.salesOrderService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取销售订单全景详情（无成本权限时剔除成本与毛利字段）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_QUERY)
  @Get(':id')
  async getDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderSalesOrderVo> {
    return this.salesOrderService.getDetail(id, user.id)
  }

  @ApiOperation({ summary: '逐项检查关单前置条件' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_QUERY)
  @Get(':id/close-check')
  async getCloseCheck(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderCloseCheckResultVo> {
    return this.salesOrderService.getCloseCheck(id, user.id)
  }

  @ApiOperation({ summary: '执行销售订单结案关单' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_CLOSE)
  @OperateLog('销售订单', '结案关单')
  @Post(':id/close')
  async close(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OrderCloseDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.salesOrderService.close(id, dto, user.id)
  }
}
