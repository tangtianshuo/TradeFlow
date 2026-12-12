/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 资金与成本控制器：应收计划、收退款核销、成本查询/录入、改单提交与审批接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { ORDER_PERMISSION_CODES } from '../permissions'
import {
  OrderChangeApproveDto,
  OrderChangeCreateDto,
  OrderCostCreateDto,
  PaymentReceiptCreateDto,
  ReceivablePlanCreateDto,
} from './dto/finance.dto'
import type {
  OrderChangeRecordVo,
  OrderCostItemVo,
  OrderCostSummaryVo,
  OrderPaymentReceiptVo,
  OrderReceivablePlanVo,
} from './dto/finance.dto'
import { OrderFinanceService } from './finance.service'

@ApiTags('交易履约-资金成本')
@ApiBearerAuth()
@Controller('order/sales-orders')
export class OrderFinanceController {
  constructor(private readonly financeService: OrderFinanceService) {}

  @ApiOperation({ summary: '查询订单成本明细与毛利汇总' })
  @RequirePermissions(ORDER_PERMISSION_CODES.COST_QUERY)
  @Get(':id/costs')
  async getCosts(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderCostSummaryVo> {
    return this.financeService.getCosts(id, user.id)
  }

  @ApiOperation({ summary: '新增应收款计划节点' })
  @RequirePermissions(ORDER_PERMISSION_CODES.PAYMENT_MANAGE)
  @OperateLog('资金成本', '新增应收计划')
  @Post(':id/receivable-plans')
  async createReceivablePlan(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReceivablePlanCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderReceivablePlanVo> {
    return this.financeService.createReceivablePlan(id, dto, user.id)
  }

  @ApiOperation({ summary: '财务确认实收核销或退款支出（锁定收款汇率）' })
  @RequirePermissions(ORDER_PERMISSION_CODES.PAYMENT_MANAGE)
  @OperateLog('资金成本', '登记收退款核销')
  @Post(':id/receipts')
  async createReceipt(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: PaymentReceiptCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderPaymentReceiptVo> {
    return this.financeService.createReceipt(id, dto, user.id)
  }

  @ApiOperation({ summary: '录入预估或财务确认成本' })
  @RequirePermissions(ORDER_PERMISSION_CODES.COST_MANAGE)
  @OperateLog('资金成本', '录入订单成本')
  @Post(':id/costs')
  async createCost(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OrderCostCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderCostItemVo> {
    return this.financeService.createCost(id, dto, user.id)
  }

  @ApiOperation({ summary: '提交订单改单变更申请' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_UPDATE)
  @OperateLog('资金成本', '提交改单申请')
  @Post(':id/changes')
  async createChange(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OrderChangeCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderChangeRecordVo> {
    return this.financeService.createChange(id, dto, user.id)
  }
}

@ApiTags('交易履约-资金成本')
@ApiBearerAuth()
@Controller('order/changes')
export class OrderChangeApproveController {
  constructor(private readonly financeService: OrderFinanceService) {}

  @ApiOperation({ summary: '主管审批订单变更单' })
  @RequirePermissions(ORDER_PERMISSION_CODES.ORDER_APPROVE)
  @OperateLog('资金成本', '审批改单申请')
  @Post(':changeId/approve')
  async approveChange(
    @Param('changeId', new ParseUUIDPipe({ version: '4' })) changeId: string,
    @Body() dto: OrderChangeApproveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.financeService.approveChange(changeId, dto, user.id)
  }
}
